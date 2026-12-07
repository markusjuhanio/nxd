// exec-stream.ts — the streaming runner: line-split stdout via callback,
// optional stderr callback, kill-on-exit registry. Shares exec.ts's launch
// internals; the contract lives in "exec.ts API" — docs/ki/core/01-shared-core.md.

import { createInterface } from 'node:readline';
import { StringDecoder } from 'node:string_decoder';

import type { Runner } from './exec.ts';

import { ExecError } from './exec.ts';
import {
  assertProgramArguments,
  doNothing,
  mergedEnvironment,
  nodeProcessRunner,
} from './exec.ts';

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

  const onSignal = (signalName: NodeJS.Signals) => {
    process.removeListener(signalName, onSignal);
    killAllStreams();
    process.kill(process.pid, signalName); // re-raise with no listener → default action
  };

  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
};

export const stream = (
  argv: string[],
  options: StreamOptions,
): StreamHandle => {
  assertProgramArguments(argv, options.allowShell === true);
  const runner = options.runner ?? nodeProcessRunner;
  const stderrMode = options.onStderr ? 'pipe' : (options.stderr ?? 'inherit');
  const child = runner.spawn(argv, {
    cwd: options.cwd,
    env: mergedEnvironment(options.env),
    stdio: ['ignore', 'pipe', stderrMode],
  });

  const kill = (signal: NodeJS.Signals = 'SIGTERM') => {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  };

  if (options.killOnExit !== false) {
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
    child.on('error', (error: Error) => {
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
          spawnMessage: error.message,
        }),
      );
    });
  });

  // marks the promise handled — a caller that awaits `closed` later
  // cannot trip Node's unhandled-rejection crash first; the awaiting
  // caller still gets the rejection
  void closed.catch(doNothing);

  if (child.stdout) {
    const lineReader = createInterface({
      crlfDelay: Infinity,
      input: child.stdout,
    });
    lineReader.on('line', options.onLine);
    child.stdout.on('error', doNothing);
  }

  if (options.onStderr && child.stderr) {
    const decoder = new StringDecoder('utf8');
    child.stderr.on('data', (chunk: Buffer) =>
      options.onStderr?.(decoder.write(chunk)),
    );
    child.stderr.on('end', () => options.onStderr?.(decoder.end()));
    child.stderr.on('error', doNothing);
  }

  return { closed, kill, pid: child.pid };
};
