// core/exec.ts — the only way root code starts external programs.
// Contract: "exec.ts API" section of the ts-core plan (project folder docs/plans/).
// argv arrays only, shell never involved; secrets reach a child via `input`
// (stdin, then EOF) or a fetch body — never argv or env. Config values are
// never written into process.env: each call merges opts.env ephemerally.

import { spawn } from 'node:child_process';
import type { SpawnOptions } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';

export type StdioOpt = 'capture' | 'inherit' | 'ignore';
export type StderrOpt = StdioOpt | 'merge'; // 'merge' = bash 2>&1 (stderr joins stdout)

export interface RunResult {
  stdout: string; // '' unless stdout: 'capture'
  stderr: string; // '' unless stderr: 'capture'
  code: number | null; // exit code; null on signal/timeout/spawn failure
  signal: NodeJS.Signals | null;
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
  readonly argv: string[];
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  readonly outputLimit: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly stage?: number; // pipe() only: index of the failing stage

  constructor(init: {
    argv: string[];
    code: number | null;
    signal: NodeJS.Signals | null;
    timedOut?: boolean;
    outputLimit?: boolean;
    spawnMessage?: string;
    stdout?: string;
    stderr?: string;
    stage?: number;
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
}

function execMessage(i: {
  argv: string[];
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut?: boolean;
  outputLimit?: boolean;
  spawnMessage?: string;
}): string {
  const cmd = i.argv.join(' ');
  if (i.spawnMessage !== undefined) return `${cmd}: ${i.spawnMessage}`;
  if (i.timedOut) return `${cmd} timed out`;
  if (i.outputLimit) return `${cmd} output exceeded the buffer limit`;
  if (i.signal !== null) return `${cmd} killed by ${i.signal}`;
  return `${cmd} exited with code ${i.code}`;
}

// Minimal spawn-shaped surface so tests can inject fakes; the default wraps
// node:child_process. argv[0] is the program, the rest are its arguments.
export interface SpawnedChild {
  readonly pid?: number | undefined;
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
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

const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'fish', 'ash', 'csh', 'tcsh']);

// Any shell as argv[0] is refused, whatever the args: a script operand, -c,
// stdin-fed commands (`bash`, `bash -s`, `bash -`) and option tricks all run
// strings the same way. basename is lowercased — case-insensitive filesystems
// resolve BASH → bash. allowShell:true is the explicit escape hatch for known
// cases (running a pre-TS deploy.sh on rollback before S11). Launcher-wrapped
// forms (`env bash`, `sudo bash`) are not unwrapped — convention + review
// covers them.
function isShellArgv0(argv: readonly string[]): boolean {
  return argv.length > 0 && SHELLS.has(basename(argv[0]).toLowerCase());
}

function assertArgv(argv: readonly string[], allowShell: boolean): void {
  if (argv.length === 0 || argv.some((a) => typeof a !== 'string')) {
    throw new Error('argv must be a non-empty string array');
  }
  if (!allowShell && isShellArgv0(argv)) {
    throw new Error(`shell argv[0] is not allowed without allowShell: ${argv.join(' ')}`);
  }
}

function noop(): void {}

interface CollectBuf {
  chunks: Buffer[];
  bytes: number;
  limit: number; // 0 = no cap
  exceeded: boolean;
}

function newBuf(limit: number | undefined): CollectBuf {
  return { chunks: [], bytes: 0, limit: limit ?? 0, exceeded: false };
}

function push(buf: CollectBuf, chunk: Buffer): void {
  buf.chunks.push(chunk);
  buf.bytes += chunk.length;
  if (buf.limit > 0 && buf.bytes > buf.limit) buf.exceeded = true;
}

function text(buf: CollectBuf): string {
  return buf.chunks.length === 0 ? '' : Buffer.concat(buf.chunks).toString('utf8');
}

interface LaunchConfig {
  argv: string[];
  env: NodeJS.ProcessEnv;
  cwd?: string;
  stdin: 'ignore' | 'inherit' | 'pipe';
  input?: string | Uint8Array;
  stdout: 'pipe' | 'inherit' | 'ignore';
  stderr: 'pipe' | 'inherit' | 'ignore';
  collectStdout: boolean;
  collectStderr: boolean;
  timeoutMs: number;
  killAfterMs: number;
  maxBufferBytes?: number;
  runner: Runner;
}

interface Launched {
  child: SpawnedChild;
  done: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  timedOut: boolean;
  outputLimit: boolean;
  spawnError: Error | null;
  stdoutBuf: CollectBuf;
  stderrBuf: CollectBuf;
  kill(): void;
}

function launch(cfg: LaunchConfig): Launched {
  const l = {} as Launched;
  l.timedOut = false;
  l.outputLimit = false;
  l.spawnError = null;
  l.stdoutBuf = newBuf(cfg.collectStdout ? cfg.maxBufferBytes : undefined);
  l.stderrBuf = newBuf(cfg.collectStderr ? cfg.maxBufferBytes : undefined);

  const child = cfg.runner.spawn(cfg.argv, {
    env: cfg.env,
    cwd: cfg.cwd,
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
    killTimer = setTimeout(() => signal('SIGKILL'), cfg.killAfterMs);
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

  const overflow = () => {
    if (!l.outputLimit) {
      l.outputLimit = true;
      l.kill();
    }
  };
  if (cfg.collectStdout && child.stdout) {
    child.stdout.on('data', (chunk: Buffer) => {
      push(l.stdoutBuf, chunk);
      if (l.stdoutBuf.exceeded) overflow();
    });
    child.stdout.on('error', noop);
  }
  if (cfg.collectStderr && child.stderr) {
    child.stderr.on('data', (chunk: Buffer) => {
      push(l.stderrBuf, chunk);
      if (l.stderrBuf.exceeded) overflow();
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
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (l.stdoutBuf.exceeded || l.stderrBuf.exceeded) l.outputLimit = true;
      resolve({ code, signal: sig });
    };
    child.on('close', finish);
    child.on('error', (err) => {
      l.spawnError = err;
      finish(null, null);
    });
  });

  return l;
}

export interface RunOptions {
  input?: string | Uint8Array; // child stdin data, then EOF — THE secrets channel
  env?: Record<string, string>; // merged over process.env, ephemeral per call
  cwd?: string;
  timeoutMs?: number; // per child; default 0 = no timeout (bash parity)
  killAfterMs?: number; // TERM→KILL grace after a timeout, default 5000
  allowFail?: boolean; // non-zero/signal → resolve instead of throwing (bash || true)
  stdin?: 'ignore' | 'inherit'; // default 'ignore'
  stdout?: StdioOpt; // default 'capture'
  stderr?: StderrOpt; // default 'inherit' (bash parity)
  maxBufferBytes?: number; // per captured stream; unset = no cap
  allowShell?: boolean; // permit a shell argv[0]; default false = reject (see isShellArgv0)
  runner?: Runner; // test injection; entry points never pass it
}

// 'capture' and 'merge' both need the stream piped so exec.ts can route it
function stderrStdio(mode: StderrOpt | undefined): 'pipe' | 'inherit' | 'ignore' {
  if (mode === 'capture' || mode === 'merge') return 'pipe';
  return mode ?? 'inherit';
}

function mergedEnv(extra: Record<string, string> | undefined): NodeJS.ProcessEnv {
  return extra === undefined ? { ...process.env } : { ...process.env, ...extra };
}

export async function run(argv: string[], opts: RunOptions = {}): Promise<RunResult> {
  assertArgv(argv, opts.allowShell === true);
  const stdoutMode = opts.stdout ?? 'capture';
  const stderrMode = opts.stderr ?? 'inherit';
  const collectStdout = stdoutMode === 'capture';
  const l = launch({
    argv,
    env: mergedEnv(opts.env),
    cwd: opts.cwd,
    stdin: opts.input !== undefined ? 'pipe' : (opts.stdin ?? 'ignore'),
    input: opts.input,
    stdout: collectStdout ? 'pipe' : stdoutMode,
    stderr: stderrStdio(stderrMode),
    collectStdout,
    collectStderr: stderrMode === 'capture',
    timeoutMs: opts.timeoutMs ?? 0,
    killAfterMs: opts.killAfterMs ?? 5000,
    maxBufferBytes: opts.maxBufferBytes,
    runner: opts.runner ?? nodeRunner,
  });

  if (stderrMode === 'merge' && l.child.stderr) {
    // 2>&1: route the child's stderr into its stdout destination, in arrival
    // order (best-effort interleave, same as execa's `all`)
    l.child.stderr.on('error', noop);
    l.child.stderr.on('data', (chunk: Buffer) => {
      if (collectStdout) {
        push(l.stdoutBuf, chunk);
        if (l.stdoutBuf.exceeded) overflow(l);
      } else if (stdoutMode === 'inherit') {
        process.stdout.write(chunk);
      }
      // 'ignore' → drop
    });
  }

  const { code, signal } = await l.done;
  const result: RunResult = {
    stdout: collectStdout ? text(l.stdoutBuf) : '',
    stderr: stderrMode === 'capture' ? text(l.stderrBuf) : '',
    code,
    signal,
  };
  // allowFail mirrors `|| true`: it covers non-zero exit and signals only.
  // Spawn errors, timeouts and output-limit kills always reject.
  const operational = l.spawnError !== null || l.timedOut || l.outputLimit;
  const exitFailed = signal !== null || code !== 0;
  if (operational || (exitFailed && !opts.allowFail)) {
    throw new ExecError({
      argv,
      code,
      signal,
      timedOut: l.timedOut,
      outputLimit: l.outputLimit,
      spawnMessage: l.spawnError?.message,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  }
  return result;
}

function overflow(l: Launched): void {
  if (!l.outputLimit) {
    l.outputLimit = true;
    l.kill();
  }
}

export interface PipeOptions {
  input?: string | Uint8Array; // → FIRST stage's stdin
  first?: { stdin?: 'ignore' | 'inherit' };
  last?: { stdout?: StdioOpt }; // default 'capture'
  stderr?: StderrOpt; // applies to EVERY stage; default 'inherit'
  env?: Record<string, string>; // all stages
  cwd?: string; // all stages
  timeoutMs?: number; // per stage; default 0
  killAfterMs?: number;
  pipefail?: boolean; // default false = bash default: last stage's status only
  allowFail?: boolean;
  maxBufferBytes?: number; // per captured stream (last stdout, captured stderrs)
  allowShell?: boolean; // applies to EVERY stage; default false = reject
  runner?: Runner;
}

// stage[i].stdout feeds stage[i+1].stdin; middle stages are pipe-in/pipe-out only.
export async function pipe(
  stages: readonly string[][],
  opts: PipeOptions = {},
): Promise<PipeResult> {
  if (stages.length < 2) {
    throw new Error('pipe needs at least 2 stages (use run for one)');
  }
  const allowShell = opts.allowShell === true;
  for (const s of stages) assertArgv(s, allowShell);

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
        env,
        cwd: opts.cwd,
        stdin: stdinKind,
        input: isFirst ? opts.input : undefined,
        stdout: isLast ? (collectLastStdout ? 'pipe' : lastStdoutMode) : 'pipe',
        stderr: stderrStdio(stderrMode),
        collectStdout: isLast && collectLastStdout,
        collectStderr: stderrMode === 'capture',
        timeoutMs,
        killAfterMs,
        maxBufferBytes: opts.maxBufferBytes,
        runner: opts.runner ?? nodeRunner,
      }),
    });
  }

  // wire stage i stdout → stage i+1 stdin
  for (let i = 0; i < lastIdx; i++) {
    const src = all[i].l.child.stdout;
    const dst = all[i + 1].l.child.stdin;
    if (!src || !dst) {
      // a spawn-failed stage: close the next stdin so the pipeline unwinds
      try {
        all[i + 1].l.child.stdin?.end();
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
        if (last.stdoutBuf.exceeded) overflow(last);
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
    stdout: collectLastStdout ? text(last.stdoutBuf) : '',
    stderr: stderrMode === 'capture' ? text(last.stderrBuf) : '',
    code: settled[lastIdx].code,
    signal: settled[lastIdx].signal,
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
      signal: settled[failIdx].signal,
      timedOut: e.l.timedOut,
      outputLimit: e.l.outputLimit,
      spawnMessage: e.l.spawnError?.message,
      stdout: failIdx === lastIdx ? lastResult.stdout : '',
      stderr: failIdx === lastIdx ? lastResult.stderr : stageResults[failIdx].stderr,
      stage: failIdx,
    });
  }

  return { last: lastResult, stages: stageResults };
}

// Two readable streams into one writable; the destination ends only when BOTH
// sources ended (used for stderr:'merge' feeding the next pipe stage).
function pipeTwoTo(a: Readable, b: Readable, dest: Writable): void {
  let pending = 2;
  const markEnded = (s: Readable) => {
    let done = false;
    const fin = () => {
      if (done) return;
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
}

export interface StreamOptions {
  onLine: (line: string) => void; // child stdout split into lines
  onStderr?: (chunk: string) => void; // if set, stderr is piped to this callback
  stderr?: 'inherit' | 'ignore'; // default 'inherit'; ignored when onStderr set
  env?: Record<string, string>;
  cwd?: string;
  killOnExit?: boolean; // default true: SIGTERM children on process exit/signals
  allowShell?: boolean; // default false = reject a shell argv[0]
  runner?: Runner;
}

export interface StreamHandle {
  readonly pid: number | undefined;
  kill(signal?: NodeJS.Signals): void;
  readonly closed: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

// Registry so many stream() children share one set of process hooks; installed
// once and left in place (killAllStreams over an empty set is a no-op).
const streamKillers = new Set<() => void>();
let streamHooksInstalled = false;

function killAllStreams(): void {
  for (const kill of [...streamKillers]) kill();
}

function installStreamHooks(): void {
  if (streamHooksInstalled) return;
  streamHooksInstalled = true;
  process.on('exit', killAllStreams);
  const onSignal = (sig: NodeJS.Signals) => {
    process.removeListener(sig, onSignal);
    killAllStreams();
    process.kill(process.pid, sig); // re-raise with no listener → default action
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
}

export function stream(argv: string[], opts: StreamOptions): StreamHandle {
  assertArgv(argv, opts.allowShell === true);
  const runner = opts.runner ?? nodeRunner;
  const stderrMode = opts.onStderr ? 'pipe' : (opts.stderr ?? 'inherit');
  const child = runner.spawn(argv, {
    env: mergedEnv(opts.env),
    cwd: opts.cwd,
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

  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve) => {
      let settled = false;
      const finish = (code: number | null, signal: NodeJS.Signals | null) => {
        if (settled) return;
        settled = true;
        unregister();
        resolve({ code, signal });
      };
      child.on('close', finish);
      child.on('error', () => finish(null, null));
    },
  );

  if (child.stdout) {
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', opts.onLine);
    child.stdout.on('error', noop);
  }
  if (opts.onStderr && child.stderr) {
    const dec = new StringDecoder('utf8');
    child.stderr.on('data', (chunk: Buffer) => opts.onStderr?.(dec.write(chunk)));
    child.stderr.on('end', () => opts.onStderr?.(dec.end()));
    child.stderr.on('error', noop);
  }
  child.on('error', noop);

  return { pid: child.pid, kill, closed };
}
