// The only way root code starts external programs.
// Contract: "exec.ts API" — docs/ki/core/01-shared-core.md.
// argv arrays only, shell never involved; secrets reach a child via `input`
// (stdin, then EOF) or a fetch body — never argv or env. Config values are
// never written into process.env: each call merges opts.env into a copy
// that only exists for that one child.
// run() and the shared child-launch internals live here; pipe() lives in
// exec-pipe.ts and stream() in exec-stream.ts.

import type { SpawnOptions } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { basename } from 'node:path';

export type StdioOpt = 'capture' | 'inherit' | 'ignore';
export type StderrOpt = StdioOpt | 'merge'; // 'merge' = stderr joins stdout (2>&1)

export interface RunResult {
  code: number | null; // exit code; null on signal/timeout/spawn failure
  signal: NodeJS.Signals | null;
  stderr: string; // '' unless stderr: 'capture'
  stdout: string; // '' unless stdout: 'capture'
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

// The exit status for a failed child: the child's code, else 128+signo for
// a signal death, else 1. The parameter is the minimal spawn-result shape —
// ExecError and RunResult both satisfy it.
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

export const nodeRunner: Runner = {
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
// stdin-fed commands (a bare shell name, `-s`, `-`) and option tricks all
// run strings the same way. basename is lowercased so a case-insensitive
// filesystem cannot hide an uppercase shell name from the check.
// allowShell:true is the explicit way to skip this; no current caller needs it.
// Launcher-wrapped forms (`env sh`, `sudo sh`) are not unwrapped —
// convention + review covers them.
const isShellArgv0 = (argv: readonly string[]): boolean => {
  return argv.length > 0 && SHELLS.has(basename(argv[0]).toLowerCase());
};

export const assertArgv = (
  argv: readonly string[],
  allowShell: boolean,
): void => {
  if (argv.length === 0 || argv.some((a) => typeof a !== 'string')) {
    throw new Error('argv must be a non-empty string array');
  }
  if (!allowShell && isShellArgv0(argv)) {
    throw new Error(
      `shell argv[0] is not allowed without allowShell: ${argv.join(' ')}`,
    );
  }
};

export const noop = (): void => {};

interface CollectBuf {
  bytes: number;
  chunks: Buffer[];
  exceeded: boolean;
  limit: number; // 0 = no cap
}

const newBuf = (limit: number | undefined): CollectBuf => {
  return { bytes: 0, chunks: [], exceeded: false, limit: limit ?? 0 };
};

export const push = (buf: CollectBuf, chunk: Buffer): void => {
  buf.chunks.push(chunk);
  buf.bytes += chunk.length;
  if (buf.limit > 0 && buf.bytes > buf.limit) {
    buf.exceeded = true;
  }
};

export const text = (buf: CollectBuf): string => {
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

export interface Launched {
  child: SpawnedChild;
  done: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  kill(): void;
  outputLimit: boolean;
  spawnError: Error | null;
  stderrBuf: CollectBuf;
  stdoutBuf: CollectBuf;
  timedOut: boolean;
}

export const launch = (cfg: LaunchConfig): Launched => {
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
      // no input is left open — pipe() stream wiring feeds it.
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
  allowFail?: boolean; // non-zero/signal → resolve instead of throwing
  allowShell?: boolean; // permit a shell argv[0]; default false = reject (see isShellArgv0)
  cwd?: string;
  env?: Record<string, string>; // merged over process.env for this one call only
  input?: string | Uint8Array; // child stdin data, then EOF — THE secrets channel
  killAfterMs?: number; // TERM→KILL grace after a timeout, default 5000
  maxBufferBytes?: number; // per captured stream; unset = no cap
  runner?: Runner; // test injection; entry points never pass it
  stderr?: StderrOpt; // default 'inherit'
  stdin?: 'ignore' | 'inherit'; // default 'ignore'
  stdout?: StdioOpt; // default 'capture'
  timeoutMs?: number; // per child; default 0 = no timeout
}

// 'capture' and 'merge' both need the stream piped so exec.ts can route it
export const stderrStdio = (
  mode: StderrOpt | undefined,
): 'pipe' | 'inherit' | 'ignore' => {
  if (mode === 'capture' || mode === 'merge') {
    return 'pipe';
  }
  return mode ?? 'inherit';
};

export const mergedEnv = (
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
    // stderr 'merge': route the child's stderr into its stdout destination,
    // in arrival order (best-effort interleave)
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

  // allowFail covers non-zero exit and signals only. Spawn errors, timeouts
  // and output-limit kills always reject.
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

export const overflow = (l: Launched): void => {
  if (!l.outputLimit) {
    l.outputLimit = true;
    l.kill();
  }
};
