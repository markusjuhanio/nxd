// core/runtime/exec.ts — the only way root code starts external programs.
// Contract: "exec.ts API" — docs/ki/core/01-shared-core.md (origin: ts-core migration).
// argv arrays only, shell never involved; secrets reach a child via `input`
// (stdin, then EOF) or a fetch body — never argv or env. Config values are
// never written into process.env: each call merges opts.env ephemerally.

import type { SpawnOptions } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import { StringDecoder } from 'node:string_decoder';

export type StdioOpt = 'capture' | 'inherit' | 'ignore';
export type StderrOpt = StdioOpt | 'merge'; // 'merge' = bash 2>&1 (stderr joins stdout)

export interface RunResult {
  code: number | null; // exit code; null on signal/timeout/spawn failure
  signal: NodeJS.Signals | null;
  stderr: string; // '' unless stderr: 'capture'
  stdout: string; // '' unless stdout: 'capture'
}

export interface PipeStageResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string; // that stage's stderr when opts.stderr === 'capture', else ''
}

export interface PipeResult {
  last: RunResult; // last stage's stdout/stderr/code
  stages: PipeStageResult[]; // every stage, in order
}

export class ExecError extends Error {
  constructor(init: {
    argv: string[];
    code: number | null;
    outputLimit?: boolean;
    signal: NodeJS.Signals | null;
    spawnMessage?: string;
    stage?: number;
    stderr?: string;
    stdout?: string;
    timedOut?: boolean;
  }) {
    super(execMessage(init));
    this.name = 'ExecError';
    this.argv = init.argv;
    this.code = init.code;
    this.signal = init.signal;
    this.timedOut = init.timedOut ?? false;
    this.outputLimit = init.outputLimit ?? false;
    this.stdout = init.stdout ?? '';
    this.stderr = init.stderr ?? '';
    this.stage = init.stage;
  }
  readonly argv: string[];
  readonly code: number | null;
  readonly outputLimit: boolean;
  readonly signal: NodeJS.Signals | null;
  readonly stage?: number; // pipe() only: index of the failing stage
  readonly stderr: string;
  readonly stdout: string;
  readonly timedOut: boolean;
}

const execMessage = (i: {
  argv: string[];
  code: number | null;
  outputLimit?: boolean;
  signal: NodeJS.Signals | null;
  spawnMessage?: string;
  timedOut?: boolean;
}): string => {
  const cmd = i.argv.join(' ');
  if (i.spawnMessage !== undefined) {
    return `${cmd}: ${i.spawnMessage}`;
  }
  if (i.timedOut) {
    return `${cmd} timed out`;
  }
  if (i.outputLimit) {
    return `${cmd} output exceeded the buffer limit`;
  }
  if (i.signal !== null) {
    return `${cmd} killed by ${i.signal}`;
  }
  return `${cmd} exited with code ${i.code}`;
};

// The exit status bash's set -e would propagate for a failed child: the
// child's code, else 128+signo for a signal death, else 1. The parameter is
// the minimal spawn-result shape — ExecError and RunResult both satisfy it.
export const execCode = (err: {
  code: number | null;
  signal: NodeJS.Signals | null;
}): number => {
  return (
    err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal])
  );
};

// Minimal spawn-shaped surface so tests can inject fakes; the default wraps
// node:child_process. argv[0] is the program, the rest are its arguments.
export interface SpawnedChild {
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'error', listener: (err: Error) => void): this;
  on(
    event: 'close',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): this;
  readonly pid?: number | undefined;
  readonly stderr: Readable | null;
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
}

export interface Runner {
  spawn(argv: string[], options: SpawnOptions): SpawnedChild;
}

const nodeRunner: Runner = {
  spawn(argv, options) {
    const [file, ...args] = argv;
    return spawn(file, args, options);
  },
};

const SHELLS = new Set([
  'sh',
  'bash',
  'dash',
  'zsh',
  'ksh',
  'fish',
  'ash',
  'csh',
  'tcsh',
]);

// Any shell as argv[0] is refused, whatever the args: a script operand, -c,
// stdin-fed commands (`bash`, `bash -s`, `bash -`) and option tricks all run
// strings the same way. basename is lowercased — case-insensitive filesystems
// resolve BASH → bash. allowShell:true is the explicit escape hatch; no
// current caller needs it (deploy.ts's `bash -n` loop was removed at S12).
// A pre-TS deploy rollback execs the script directly — no allowShell.
// Launcher-wrapped forms (`env bash`, `sudo bash`) are not unwrapped —
// convention + review covers them.
const isShellArgv0 = (argv: readonly string[]): boolean => {
  return argv.length > 0 && SHELLS.has(basename(argv[0]).toLowerCase());
};

const assertArgv = (argv: readonly string[], allowShell: boolean): void => {
  if (argv.length === 0 || argv.some((a) => typeof a !== 'string')) {
    throw new Error('argv must be a non-empty string array');
  }
  if (!allowShell && isShellArgv0(argv)) {
    throw new Error(
      `shell argv[0] is not allowed without allowShell: ${argv.join(' ')}`,
    );
  }
};

const noop = (): void => {};

interface CollectBuf {
  bytes: number;
  chunks: Buffer[];
  exceeded: boolean;
  limit: number; // 0 = no cap
}

const newBuf = (limit: number | undefined): CollectBuf => {
  return { bytes: 0, chunks: [], exceeded: false, limit: limit ?? 0 };
};

const push = (buf: CollectBuf, chunk: Buffer): void => {
  buf.chunks.push(chunk);
  buf.bytes += chunk.length;
  if (buf.limit > 0 && buf.bytes > buf.limit) {
    buf.exceeded = true;
  }
};

const text = (buf: CollectBuf): string => {
  return buf.chunks.length === 0
    ? ''
    : Buffer.concat(buf.chunks).toString('utf8');
};

interface LaunchConfig {
  argv: string[];
  collectStderr: boolean;
  collectStdout: boolean;
  cwd?: string;
  env: NodeJS.ProcessEnv;
  input?: string | Uint8Array;
  killAfterMs: number;
  maxBufferBytes?: number;
  runner: Runner;
  stderr: 'pipe' | 'inherit' | 'ignore';
  stdin: 'ignore' | 'inherit' | 'pipe';
  stdout: 'pipe' | 'inherit' | 'ignore';
  timeoutMs: number;
}

interface Launched {
  child: SpawnedChild;
  done: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  kill(): void;
  outputLimit: boolean;
  spawnError: Error | null;
  stderrBuf: CollectBuf;
  stdoutBuf: CollectBuf;
  timedOut: boolean;
}

const launch = (cfg: LaunchConfig): Launched => {
  const l = {} as Launched;
  l.timedOut = false;
  l.outputLimit = false;
  l.spawnError = null;
  l.stdoutBuf = newBuf(cfg.collectStdout ? cfg.maxBufferBytes : undefined);
  l.stderrBuf = newBuf(cfg.collectStderr ? cfg.maxBufferBytes : undefined);

  const child = cfg.runner.spawn(cfg.argv, {
    cwd: cfg.cwd,
    env: cfg.env,
    stdio: [cfg.stdin, cfg.stdout, cfg.stderr],
  });
  l.child = child;

  const signal = (sig: NodeJS.Signals) => {
    try {
      child.kill(sig);
    } catch {
      /* already gone */
    }
  };
  let killTimer: NodeJS.Timeout | undefined;
  l.kill = () => {
    signal('SIGTERM');
    killTimer = setTimeout(() => {
      signal('SIGKILL');
    }, cfg.killAfterMs);
    killTimer.unref();
  };

  if (cfg.stdin === 'pipe') {
    child.stdin?.on('error', noop); // EPIPE when the child exits before reading
    if (cfg.input !== undefined) {
      // exec.ts owns this stdin: write the data, then EOF. A 'pipe' stdin with
      // no input is left open — a pipe() stage feeds it via stream wiring.
      child.stdin?.write(cfg.input);
      child.stdin?.end();
    }
  }

  if (cfg.collectStdout && child.stdout) {
    child.stdout.on('data', (chunk: Buffer) => {
      push(l.stdoutBuf, chunk);
      if (l.stdoutBuf.exceeded) {
        overflow(l);
      }
    });
    child.stdout.on('error', noop);
  }
  if (cfg.collectStderr && child.stderr) {
    child.stderr.on('data', (chunk: Buffer) => {
      push(l.stderrBuf, chunk);
      if (l.stderrBuf.exceeded) {
        overflow(l);
      }
    });
    child.stderr.on('error', noop);
  }

  let timeoutTimer: NodeJS.Timeout | undefined;
  if (cfg.timeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      l.timedOut = true;
      l.kill();
    }, cfg.timeoutMs);
    timeoutTimer.unref();
  }

  l.done = new Promise((resolve) => {
    let settled = false;
    const finish = (code: number | null, sig: NodeJS.Signals | null) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
      }
      if (killTimer) {
        clearTimeout(killTimer);
      }
      if (l.stdoutBuf.exceeded || l.stderrBuf.exceeded) {
        l.outputLimit = true;
      }
      resolve({ code, signal: sig });
    };
    child.on('close', finish);
    child.on('error', (err) => {
      l.spawnError = err;
      finish(null, null);
    });
  });

  return l;
};

export interface RunOptions {
  allowFail?: boolean; // non-zero/signal → resolve instead of throwing (bash || true)
  allowShell?: boolean; // permit a shell argv[0]; default false = reject (see isShellArgv0)
  cwd?: string;
  env?: Record<string, string>; // merged over process.env, ephemeral per call
  input?: string | Uint8Array; // child stdin data, then EOF — THE secrets channel
  killAfterMs?: number; // TERM→KILL grace after a timeout, default 5000
  maxBufferBytes?: number; // per captured stream; unset = no cap
  runner?: Runner; // test injection; entry points never pass it
  stderr?: StderrOpt; // default 'inherit' (bash parity)
  stdin?: 'ignore' | 'inherit'; // default 'ignore'
  stdout?: StdioOpt; // default 'capture'
  timeoutMs?: number; // per child; default 0 = no timeout (bash parity)
}

// 'capture' and 'merge' both need the stream piped so exec.ts can route it
const stderrStdio = (
  mode: StderrOpt | undefined,
): 'pipe' | 'inherit' | 'ignore' => {
  if (mode === 'capture' || mode === 'merge') {
    return 'pipe';
  }
  return mode ?? 'inherit';
};

const mergedEnv = (
  extra: Record<string, string> | undefined,
): NodeJS.ProcessEnv => {
  return extra === undefined
    ? { ...process.env }
    : { ...process.env, ...extra };
};

export const run = async (
  argv: string[],
  opts: RunOptions = {},
): Promise<RunResult> => {
  assertArgv(argv, opts.allowShell === true);
  const stdoutMode = opts.stdout ?? 'capture';
  const stderrMode = opts.stderr ?? 'inherit';
  const collectStdout = stdoutMode === 'capture';
  const l = launch({
    argv,
    collectStderr: stderrMode === 'capture',
    collectStdout,
    cwd: opts.cwd,
    env: mergedEnv(opts.env),
    input: opts.input,
    killAfterMs: opts.killAfterMs ?? 5000,
    maxBufferBytes: opts.maxBufferBytes,
    runner: opts.runner ?? nodeRunner,
    stderr: stderrStdio(stderrMode),
    stdin: opts.input !== undefined ? 'pipe' : (opts.stdin ?? 'ignore'),
    stdout: collectStdout ? 'pipe' : stdoutMode,
    timeoutMs: opts.timeoutMs ?? 0,
  });

  if (stderrMode === 'merge' && l.child.stderr) {
    // 2>&1: route the child's stderr into its stdout destination, in arrival
    // order (best-effort interleave, same as execa's `all`)
    l.child.stderr.on('error', noop);
    l.child.stderr.on('data', (chunk: Buffer) => {
      if (collectStdout) {
        push(l.stdoutBuf, chunk);
        if (l.stdoutBuf.exceeded) {
          overflow(l);
        }
      } else if (stdoutMode === 'inherit') {
        process.stdout.write(chunk);
      }
      // 'ignore' → drop
    });
  }

  const { code, signal } = await l.done;
  const result: RunResult = {
    code,
    signal,
    stderr: stderrMode === 'capture' ? text(l.stderrBuf) : '',
    stdout: collectStdout ? text(l.stdoutBuf) : '',
  };
  // allowFail mirrors `|| true`: it covers non-zero exit and signals only.
  // Spawn errors, timeouts and output-limit kills always reject.
  const operational = l.spawnError !== null || l.timedOut || l.outputLimit;
  const exitFailed = signal !== null || code !== 0;
  if (operational || (exitFailed && !opts.allowFail)) {
    throw new ExecError({
      argv,
      code,
      outputLimit: l.outputLimit,
      signal,
      spawnMessage: l.spawnError?.message,
      stderr: result.stderr,
      stdout: result.stdout,
      timedOut: l.timedOut,
    });
  }
  return result;
};

const overflow = (l: Launched): void => {
  if (!l.outputLimit) {
    l.outputLimit = true;
    l.kill();
  }
};

export interface PipeOptions {
  allowFail?: boolean;
  allowShell?: boolean; // applies to EVERY stage; default false = reject
  cwd?: string; // all stages
  env?: Record<string, string>; // all stages
  first?: { stdin?: 'ignore' | 'inherit' };
  input?: string | Uint8Array; // → FIRST stage's stdin
  killAfterMs?: number;
  last?: { stdout?: StdioOpt }; // default 'capture'
  maxBufferBytes?: number; // per captured stream (last stdout, captured stderrs)
  pipefail?: boolean; // default false = bash default: last stage's status only
  runner?: Runner;
  stderr?: StderrOpt; // applies to EVERY stage; default 'inherit'
  timeoutMs?: number; // per stage; default 0
}

// stage[i].stdout feeds stage[i+1].stdin; middle stages are pipe-in/pipe-out only.
export const pipe = async (
  stages: readonly string[][],
  opts: PipeOptions = {},
): Promise<PipeResult> => {
  if (stages.length < 2) {
    throw new Error('pipe needs at least 2 stages (use run for one)');
  }
  const allowShell = opts.allowShell === true;
  for (const s of stages) {
    assertArgv(s, allowShell);
  }

  const env = mergedEnv(opts.env);
  const timeoutMs = opts.timeoutMs ?? 0;
  const killAfterMs = opts.killAfterMs ?? 5000;
  const stderrMode = opts.stderr ?? 'inherit';
  const lastStdoutMode = opts.last?.stdout ?? 'capture';
  const lastIdx = stages.length - 1;
  const collectLastStdout = lastStdoutMode === 'capture';

  interface Entry {
    argv: string[];
    l: Launched;
  }
  const all: Entry[] = [];

  for (let i = 0; i < stages.length; i++) {
    const isFirst = i === 0;
    const isLast = i === lastIdx;
    const stdinKind: 'ignore' | 'inherit' | 'pipe' = isFirst
      ? opts.input !== undefined
        ? 'pipe'
        : (opts.first?.stdin ?? 'ignore')
      : 'pipe'; // fed by the previous stage
    all.push({
      argv: stages[i],
      l: launch({
        argv: stages[i],
        collectStderr: stderrMode === 'capture',
        collectStdout: isLast && collectLastStdout,
        cwd: opts.cwd,
        env,
        input: isFirst ? opts.input : undefined,
        killAfterMs,
        maxBufferBytes: opts.maxBufferBytes,
        runner: opts.runner ?? nodeRunner,
        stderr: stderrStdio(stderrMode),
        stdin: stdinKind,
        stdout: isLast ? (collectLastStdout ? 'pipe' : lastStdoutMode) : 'pipe',
        timeoutMs,
      }),
    });
  }

  // wire stage i stdout → stage i+1 stdin
  for (let i = 0; i < lastIdx; i++) {
    const src = all[i].l.child.stdout;
    const dst = all[i + 1].l.child.stdin;
    if (!src || !dst) {
      // a spawn-failed stage: close the next stdin so the pipeline unwinds,
      // and cut a started writer's reader so it dies of SIGPIPE, not blocks
      try {
        src?.destroy();
        dst?.end();
      } catch {
        /* gone */
      }
      continue;
    }
    src.on('error', noop);
    dst.on('error', noop);
    const stageErr = all[i].l.child.stderr;
    if (stderrMode === 'merge' && stageErr) {
      // this stage's stderr joins the stream going downstream (bash 2>&1 |)
      pipeTwoTo(src, stageErr, dst);
    } else {
      all[i].l.child.stderr?.on('error', noop);
      src.pipe(dst);
    }
    // if the destination dies or its stdin fails, cut the feed: the writer
    // then dies of SIGPIPE like under bash instead of blocking on a dead pipe
    const mergedErr = stderrMode === 'merge' ? stageErr : null;
    const dstGone = () => {
      src.destroy();
      mergedErr?.destroy();
    };
    const next = all[i + 1].l.child;
    next.on('close', dstGone);
    next.on('error', dstGone);
    dst.on('error', dstGone);
    // if the source dies before 'end', don't leave the destination hanging
    all[i].l.child.on('error', () => {
      try {
        dst.end();
      } catch {
        /* gone */
      }
    });
  }

  // last stage 'merge': its stderr joins its own stdout destination
  const last = all[lastIdx].l;
  if (stderrMode === 'merge' && last.child.stderr) {
    last.child.stderr.on('error', noop);
    last.child.stderr.on('data', (chunk: Buffer) => {
      if (collectLastStdout) {
        push(last.stdoutBuf, chunk);
        if (last.stdoutBuf.exceeded) {
          overflow(last);
        }
      } else if (lastStdoutMode === 'inherit') {
        process.stdout.write(chunk);
      }
    });
  }

  const settled = await Promise.all(all.map((e) => e.l.done));

  const stageResults: PipeStageResult[] = all.map((e, i) => ({
    code: settled[i].code,
    signal: settled[i].signal,
    stderr: stderrMode === 'capture' ? text(e.l.stderrBuf) : '',
  }));
  const lastResult: RunResult = {
    code: settled[lastIdx].code,
    signal: settled[lastIdx].signal,
    stderr: stderrMode === 'capture' ? text(last.stderrBuf) : '',
    stdout: collectLastStdout ? text(last.stdoutBuf) : '',
  };

  // Bash parity for exit statuses: without pipefail only the LAST stage
  // decides; with pipefail the rightmost failing stage does. But operational
  // failures (spawn error, timeout, output-limit kill) are not command results
  // — a dead middle stage would let the last stage "succeed" on truncated
  // input (e.g. tar|gpg writing an empty archive), so they reject wherever
  // they happen. allowFail covers exit codes/signals only.
  const stageOperational = (i: number): boolean => {
    const e = all[i].l;
    return e.spawnError !== null || e.timedOut || e.outputLimit;
  };
  const stageExitFailed = (i: number): boolean => {
    return settled[i].signal !== null || settled[i].code !== 0;
  };

  const opIdx = all.findIndex((_, i) => stageOperational(i));
  let failIdx = opIdx;
  if (failIdx < 0) {
    if (opts.pipefail) {
      failIdx = all.findLastIndex((_, i) => stageExitFailed(i));
    } else if (stageExitFailed(lastIdx)) {
      failIdx = lastIdx;
    }
  }

  if (failIdx >= 0 && (stageOperational(failIdx) || !opts.allowFail)) {
    const e = all[failIdx];
    throw new ExecError({
      argv: e.argv,
      code: settled[failIdx].code,
      outputLimit: e.l.outputLimit,
      signal: settled[failIdx].signal,
      spawnMessage: e.l.spawnError?.message,
      stage: failIdx,
      stderr:
        failIdx === lastIdx ? lastResult.stderr : stageResults[failIdx].stderr,
      stdout: failIdx === lastIdx ? lastResult.stdout : '',
      timedOut: e.l.timedOut,
    });
  }

  return { last: lastResult, stages: stageResults };
};

// Two readable streams into one writable; the destination ends only when BOTH
// sources ended (used for stderr:'merge' feeding the next pipe stage).
const pipeTwoTo = (a: Readable, b: Readable, dest: Writable): void => {
  let pending = 2;
  const markEnded = (s: Readable) => {
    let done = false;
    const fin = () => {
      if (done) {
        return;
      }
      done = true;
      if (--pending === 0) {
        try {
          dest.end();
        } catch {
          /* gone */
        }
      }
    };
    s.on('end', fin);
    s.on('close', fin);
    s.on('error', fin);
  };
  markEnded(a);
  markEnded(b);
  a.on('error', noop);
  b.on('error', noop);
  a.pipe(dest, { end: false });
  b.pipe(dest, { end: false });
};

export interface StreamOptions {
  allowShell?: boolean; // default false = reject a shell argv[0]
  cwd?: string;
  env?: Record<string, string>;
  killOnExit?: boolean; // default true: SIGTERM children on process exit/signals
  onLine: (line: string) => void; // child stdout split into lines
  onStderr?: (chunk: string) => void; // if set, stderr is piped to this callback
  runner?: Runner;
  stderr?: 'inherit' | 'ignore'; // default 'inherit'; ignored when onStderr set
}

export interface StreamHandle {
  // resolves on 'close'; a child 'error' (spawn/kill failure) rejects
  // ExecError like run()'s spawnMessage
  readonly closed: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>;
  kill(signal?: NodeJS.Signals): void;
  readonly pid: number | undefined;
}

// Registry so many stream() children share one set of process hooks; installed
// once and left in place (killAllStreams over an empty set is a no-op).
const streamKillers = new Set<() => void>();
let streamHooksInstalled = false;

const killAllStreams = (): void => {
  for (const kill of [...streamKillers]) {
    kill();
  }
};

const installStreamHooks = (): void => {
  if (streamHooksInstalled) {
    return;
  }
  streamHooksInstalled = true;
  process.on('exit', killAllStreams);
  const onSignal = (sig: NodeJS.Signals) => {
    process.removeListener(sig, onSignal);
    killAllStreams();
    process.kill(process.pid, sig); // re-raise with no listener → default action
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
};

export const stream = (argv: string[], opts: StreamOptions): StreamHandle => {
  assertArgv(argv, opts.allowShell === true);
  const runner = opts.runner ?? nodeRunner;
  const stderrMode = opts.onStderr ? 'pipe' : (opts.stderr ?? 'inherit');
  const child = runner.spawn(argv, {
    cwd: opts.cwd,
    env: mergedEnv(opts.env),
    stdio: ['ignore', 'pipe', stderrMode],
  });

  const kill = (signal: NodeJS.Signals = 'SIGTERM') => {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  };

  if (opts.killOnExit !== false) {
    streamKillers.add(kill);
    installStreamHooks();
  }

  const unregister = () => {
    streamKillers.delete(kill);
  };

  const closed = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    let settled = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) {
        return;
      }
      settled = true;
      unregister();
      resolve({ code, signal });
    };
    child.on('close', finish);
    // a child 'error' (spawn or kill failure) reports like run()'s
    // spawnMessage instead of an empty {null, null}
    child.on('error', (err: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      unregister();
      reject(
        new ExecError({
          argv,
          code: null,
          signal: null,
          spawnMessage: err.message,
        }),
      );
    });
  });
  // marks the promise handled — a caller that awaits `closed` later
  // cannot trip Node's unhandled-rejection crash first; the awaiting
  // caller still gets the rejection
  void closed.catch(noop);

  if (child.stdout) {
    const rl = createInterface({ crlfDelay: Infinity, input: child.stdout });
    rl.on('line', opts.onLine);
    child.stdout.on('error', noop);
  }
  if (opts.onStderr && child.stderr) {
    const dec = new StringDecoder('utf8');
    child.stderr.on('data', (chunk: Buffer) =>
      opts.onStderr?.(dec.write(chunk)),
    );
    child.stderr.on('end', () => opts.onStderr?.(dec.end()));
    child.stderr.on('error', noop);
  }

  return { closed, kill, pid: child.pid };
};
