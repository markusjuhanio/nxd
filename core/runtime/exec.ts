import type { SpawnOptions } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { basename } from 'node:path';

export type StandardStreamOption = 'capture' | 'inherit' | 'ignore';
export type StandardErrorOption = StandardStreamOption | 'merge'; // 'merge' = stderr joins stdout (2>&1)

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
    super(childFailureMessage(init));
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

const childFailureMessage = (init: {
  argv: string[];
  code: number | null;
  outputLimit?: boolean;
  signal: NodeJS.Signals | null;
  spawnMessage?: string;
  timedOut?: boolean;
}): string => {
  const command = init.argv.join(' ');

  if (init.spawnMessage !== undefined) {
    return `${command}: ${init.spawnMessage}`;
  }
  if (init.timedOut) {
    return `${command} timed out`;
  }
  if (init.outputLimit) {
    return `${command} output exceeded the buffer limit`;
  }
  if (init.signal !== null) {
    return `${command} killed by ${init.signal}`;
  }
  return `${command} exited with code ${init.code}`;
};

export const exitCodeForChildResult = (childResult: {
  code: number | null;
  signal: NodeJS.Signals | null;
}): number => {
  if (childResult.code !== null) {
    return childResult.code;
  }
  if (childResult.signal === null) {
    return 1;
  }
  return 128 + constants.signals[childResult.signal];
};

// minimal spawn-shaped surface so tests can inject fakes; the default wraps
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

export const nodeProcessRunner: Runner = {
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

// checks only argv[0]; launcher-wrapped forms such as `env sh` stay outside
// this guard by design.
export const assertProgramArguments = (
  argv: readonly string[],
  allowShell: boolean,
): void => {
  if (
    argv.length === 0 ||
    argv.some((argument) => typeof argument !== 'string')
  ) {
    throw new Error('argv must be a non-empty string array');
  }
  if (!allowShell && SHELLS.has(basename(argv[0]).toLowerCase())) {
    throw new Error(
      `shell argv[0] is not allowed without allowShell: ${argv.join(' ')}`,
    );
  }
};

export const doNothing = (): void => {};

interface CollectedBuffer {
  bytes: number;
  chunks: Buffer[];
  exceeded: boolean;
  limit: number; // 0 = no cap
}

const createCollectedBuffer = (limit: number | undefined): CollectedBuffer => {
  return { bytes: 0, chunks: [], exceeded: false, limit: limit ?? 0 };
};

export const appendBufferChunk = (
  buffer: CollectedBuffer,
  chunk: Buffer,
): void => {
  buffer.chunks.push(chunk);
  buffer.bytes += chunk.length;
  if (buffer.limit > 0 && buffer.bytes > buffer.limit) {
    buffer.exceeded = true;
  }
};

export const collectedBufferText = (buffer: CollectedBuffer): string => {
  if (buffer.chunks.length === 0) {
    return '';
  }
  return Buffer.concat(buffer.chunks).toString('utf8');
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

export interface LaunchedChild {
  child: SpawnedChild;
  done: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  kill(): void;
  outputLimit: boolean;
  spawnError: Error | null;
  stderrBuf: CollectedBuffer;
  stdoutBuf: CollectedBuffer;
  timedOut: boolean;
}

const attachBufferCollector = (
  stream: NodeJS.ReadableStream | null | undefined,
  buffer: CollectedBuffer,
  onOverflow: () => void,
): void => {
  if (!stream) {
    return;
  }
  stream.on('data', (chunk: Buffer) => {
    appendBufferChunk(buffer, chunk);
    if (buffer.exceeded) {
      onOverflow();
    }
  });
  stream.on('error', doNothing);
};

export const launchChild = (config: LaunchConfig): LaunchedChild => {
  const child = config.runner.spawn(config.argv, {
    cwd: config.cwd,
    env: config.env,
    stdio: [config.stdin, config.stdout, config.stderr],
  });
  const stdoutBuf = createCollectedBuffer(
    config.collectStdout ? config.maxBufferBytes : undefined,
  );
  const stderrBuf = createCollectedBuffer(
    config.collectStderr ? config.maxBufferBytes : undefined,
  );

  const sendSignal = (signalName: NodeJS.Signals) => {
    try {
      child.kill(signalName);
    } catch {
      // already gone
    }
  };

  let killTimer: NodeJS.Timeout | undefined;
  const kill = () => {
    sendSignal('SIGTERM');
    killTimer = setTimeout(() => {
      sendSignal('SIGKILL');
    }, config.killAfterMs);
    killTimer.unref();
  };

  const done = Promise.withResolvers<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>();
  const launchedChild: LaunchedChild = {
    child,
    done: done.promise,
    kill,
    outputLimit: false,
    spawnError: null,
    stderrBuf,
    stdoutBuf,
    timedOut: false,
  };

  if (config.stdin === 'pipe') {
    child.stdin?.on('error', doNothing); // EPIPE when the child exits before reading
    if (config.input !== undefined) {
      // exec.ts owns input stdin: write the data, then EOF. with no input,
      // pipe() owns the stream and feeds it.
      child.stdin?.write(config.input);
      child.stdin?.end();
    }
  }

  if (config.collectStdout) {
    attachBufferCollector(child.stdout, launchedChild.stdoutBuf, () => {
      killForOutputOverflow(launchedChild);
    });
  }
  if (config.collectStderr) {
    attachBufferCollector(child.stderr, launchedChild.stderrBuf, () => {
      killForOutputOverflow(launchedChild);
    });
  }

  let timeoutTimer: NodeJS.Timeout | undefined;
  if (config.timeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      launchedChild.timedOut = true;
      launchedChild.kill();
    }, config.timeoutMs);
    timeoutTimer.unref();
  }

  let settled = false;
  const finish = (code: number | null, signalName: NodeJS.Signals | null) => {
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

    if (launchedChild.stdoutBuf.exceeded || launchedChild.stderrBuf.exceeded) {
      launchedChild.outputLimit = true;
    }

    done.resolve({ code, signal: signalName });
  };

  child.on('close', finish);
  child.on('error', (error) => {
    launchedChild.spawnError = error;
    finish(null, null);
  });

  return launchedChild;
};

export interface RunOptions {
  allowFail?: boolean; // non-zero/signal → resolve instead of throwing
  allowShell?: boolean; // permit a shell argv[0]; default false = reject (see assertProgramArguments)
  cwd?: string;
  env?: Record<string, string>; // merged over process.env for this one call only
  input?: string | Uint8Array; // child stdin data, then EOF — THE secrets channel
  killAfterMs?: number; // TERM→KILL grace after a timeout, default 5000
  maxBufferBytes?: number; // per captured stream; unset = no cap
  runner?: Runner; // test injection; entry points never pass it
  stderr?: StandardErrorOption; // default 'inherit'
  stdin?: 'ignore' | 'inherit'; // default 'ignore'
  stdout?: StandardStreamOption; // default 'capture'
  timeoutMs?: number; // per child; default 0 = no timeout
}

// 'capture' and 'merge' both need the stream piped so exec.ts can route it
export const standardErrorStreamMode = (
  mode: StandardErrorOption | undefined,
): 'pipe' | 'inherit' | 'ignore' => {
  if (mode === 'capture' || mode === 'merge') {
    return 'pipe';
  }
  return mode ?? 'inherit';
};

export const mergedEnvironment = (
  extra: Record<string, string> | undefined,
): NodeJS.ProcessEnv => {
  if (extra === undefined) {
    return { ...process.env };
  }
  return { ...process.env, ...extra };
};

export const attachMergedStderr = (
  launchedChild: LaunchedChild,
  collectStdout: boolean,
  inheritStdout: boolean,
): void => {
  const stderr = launchedChild.child.stderr;
  if (!stderr) {
    return;
  }
  if (collectStdout) {
    attachBufferCollector(stderr, launchedChild.stdoutBuf, () => {
      killForOutputOverflow(launchedChild);
    });
    return;
  }
  stderr.on('error', doNothing);
  if (!inheritStdout) {
    stderr.resume();
    return;
  }
  stderr.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk);
  });
};

export const run = async (
  argv: string[],
  options: RunOptions = {},
): Promise<RunResult> => {
  assertProgramArguments(argv, options.allowShell === true);
  const stdoutMode = options.stdout ?? 'capture';
  const stderrMode = options.stderr ?? 'inherit';
  const collectStdout = stdoutMode === 'capture';

  const launchedChild = launchChild({
    argv,
    collectStderr: stderrMode === 'capture',
    collectStdout,
    cwd: options.cwd,
    env: mergedEnvironment(options.env),
    input: options.input,
    killAfterMs: options.killAfterMs ?? 5000,
    maxBufferBytes: options.maxBufferBytes,
    runner: options.runner ?? nodeProcessRunner,
    stderr: standardErrorStreamMode(stderrMode),
    stdin: options.input !== undefined ? 'pipe' : (options.stdin ?? 'ignore'),
    stdout: collectStdout ? 'pipe' : stdoutMode,
    timeoutMs: options.timeoutMs ?? 0,
  });

  if (stderrMode === 'merge') {
    // route stderr into the stdout destination in arrival order.
    attachMergedStderr(launchedChild, collectStdout, stdoutMode === 'inherit');
  }

  const { code, signal } = await launchedChild.done;

  const result: RunResult = {
    code,
    signal,
    stderr:
      stderrMode === 'capture'
        ? collectedBufferText(launchedChild.stderrBuf)
        : '',
    stdout: collectStdout ? collectedBufferText(launchedChild.stdoutBuf) : '',
  };

  // spawn errors, timeouts and output-limit kills reject even with allowFail.
  const operationalFailure =
    launchedChild.spawnError !== null ||
    launchedChild.timedOut ||
    launchedChild.outputLimit;
  const exitStatusFailed = signal !== null || code !== 0;

  if (operationalFailure || (exitStatusFailed && !options.allowFail)) {
    throw new ExecError({
      argv,
      code,
      outputLimit: launchedChild.outputLimit,
      signal,
      spawnMessage: launchedChild.spawnError?.message,
      stderr: result.stderr,
      stdout: result.stdout,
      timedOut: launchedChild.timedOut,
    });
  }

  return result;
};

export const killForOutputOverflow = (launchedChild: LaunchedChild): void => {
  if (!launchedChild.outputLimit) {
    launchedChild.outputLimit = true;
    launchedChild.kill();
  }
};
