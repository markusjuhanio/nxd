// exec-pipe.ts — the pipeline runner: stage[i].stdout feeds stage[i+1].stdin,
// bash pipefail semantics, stderr 'merge' routing. Shares exec.ts's launch
// internals; the contract lives in "exec.ts API" — docs/ki/core/01-shared-core.md.

import type { Readable, Writable } from 'node:stream';

import type {
  LaunchedChild,
  Runner,
  RunResult,
  StandardErrorOption,
  StandardStreamOption,
} from './exec.ts';

import { ExecError } from './exec.ts';
import {
  appendBufferChunk,
  assertProgramArguments,
  collectedBufferText,
  doNothing,
  killForOutputOverflow,
  launchChild,
  mergedEnvironment,
  nodeProcessRunner,
  standardErrorStreamMode,
} from './exec.ts';

export interface PipeStageResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string; // that stage's stderr when options.stderr === 'capture', else ''
}

export interface PipeResult {
  last: RunResult; // last stage's stdout/stderr/code
  stages: PipeStageResult[]; // every stage, in order
}

export interface PipeOptions {
  allowFail?: boolean;
  allowShell?: boolean; // applies to EVERY stage; default false = reject
  cwd?: string; // all stages
  env?: Record<string, string>; // all stages
  first?: { stdin?: 'ignore' | 'inherit' };
  input?: string | Uint8Array; // → FIRST stage's stdin
  killAfterMs?: number;
  last?: { stdout?: StandardStreamOption }; // default 'capture'
  maxBufferBytes?: number; // per captured stream (last stdout, captured stderrs)
  pipefail?: boolean; // default false: only the last stage's exit status decides
  runner?: Runner;
  stderr?: StandardErrorOption; // applies to EVERY stage; default 'inherit'
  timeoutMs?: number; // per stage; default 0
}

// stage[i].stdout feeds stage[i+1].stdin; middle stages are pipe-in/pipe-out only.
export const pipe = async (
  stages: readonly string[][],
  options: PipeOptions = {},
): Promise<PipeResult> => {
  if (stages.length < 2) {
    throw new Error('pipe needs at least 2 stages (use run for one)');
  }
  const allowShell = options.allowShell === true;
  for (const stageArguments of stages) {
    assertProgramArguments(stageArguments, allowShell);
  }

  const env = mergedEnvironment(options.env);
  const timeoutMs = options.timeoutMs ?? 0;
  const killAfterMs = options.killAfterMs ?? 5000;
  const stderrMode = options.stderr ?? 'inherit';
  const lastStdoutMode = options.last?.stdout ?? 'capture';
  const lastIndex = stages.length - 1;
  const collectLastStdout = lastStdoutMode === 'capture';

  interface Entry {
    argv: string[];
    launchedChild: LaunchedChild;
  }
  const all: Entry[] = [];

  for (let i = 0; i < stages.length; i++) {
    const isFirst = i === 0;
    const isLast = i === lastIndex;
    const stdinKind: 'ignore' | 'inherit' | 'pipe' = isFirst
      ? options.input !== undefined
        ? 'pipe'
        : (options.first?.stdin ?? 'ignore')
      : 'pipe'; // fed by the previous stage
    all.push({
      argv: stages[i],
      launchedChild: launchChild({
        argv: stages[i],
        collectStderr: stderrMode === 'capture',
        collectStdout: isLast && collectLastStdout,
        cwd: options.cwd,
        env,
        input: isFirst ? options.input : undefined,
        killAfterMs,
        maxBufferBytes: options.maxBufferBytes,
        runner: options.runner ?? nodeProcessRunner,
        stderr: standardErrorStreamMode(stderrMode),
        stdin: stdinKind,
        stdout: isLast ? (collectLastStdout ? 'pipe' : lastStdoutMode) : 'pipe',
        timeoutMs,
      }),
    });
  }

  // wire stage[i] stdout → stage[i+1] stdin
  for (let i = 0; i < lastIndex; i++) {
    const source = all[i].launchedChild.child.stdout;
    const destination = all[i + 1].launchedChild.child.stdin;
    if (!source || !destination) {
      // a spawn-failed stage: close the next stdin so the pipeline unwinds,
      // and cut a started writer's reader so it dies of SIGPIPE, not blocks
      try {
        source?.destroy();
        destination?.end();
      } catch {
        /* gone */
      }
      continue;
    }

    source.on('error', doNothing);
    destination.on('error', doNothing);

    const stageStderr = all[i].launchedChild.child.stderr;
    if (stderrMode === 'merge' && stageStderr) {
      // stderr 'merge': this stage's stderr joins the stream going downstream
      pipeTwoTo(source, stageStderr, destination);
    } else {
      all[i].launchedChild.child.stderr?.on('error', doNothing);
      source.pipe(destination);
    }

    // if the destination dies or its stdin fails, cut the feed: the writer
    // then dies of SIGPIPE instead of blocking on a dead pipe
    const mergedStderr = stderrMode === 'merge' ? stageStderr : null;
    const destinationClosed = () => {
      source.destroy();
      mergedStderr?.destroy();
    };
    const next = all[i + 1].launchedChild.child;
    next.on('close', destinationClosed);
    next.on('error', destinationClosed);
    destination.on('error', destinationClosed);

    // if the source dies before 'end', don't leave the destination hanging
    all[i].launchedChild.child.on('error', () => {
      try {
        destination.end();
      } catch {
        /* gone */
      }
    });
  }

  // last stage 'merge': its stderr joins its own stdout destination
  const last = all[lastIndex].launchedChild;
  if (stderrMode === 'merge' && last.child.stderr) {
    last.child.stderr.on('error', doNothing);
    last.child.stderr.on('data', (chunk: Buffer) => {
      if (collectLastStdout) {
        appendBufferChunk(last.stdoutBuf, chunk);
        if (last.stdoutBuf.exceeded) {
          killForOutputOverflow(last);
        }
      } else if (lastStdoutMode === 'inherit') {
        process.stdout.write(chunk);
      }
    });
  }

  const settled = await Promise.all(
    all.map((entry) => entry.launchedChild.done),
  );

  const stageResults: PipeStageResult[] = all.map((entry, i) => ({
    code: settled[i].code,
    signal: settled[i].signal,
    stderr:
      stderrMode === 'capture'
        ? collectedBufferText(entry.launchedChild.stderrBuf)
        : '',
  }));
  const lastResult: RunResult = {
    code: settled[lastIndex].code,
    signal: settled[lastIndex].signal,
    stderr: stderrMode === 'capture' ? collectedBufferText(last.stderrBuf) : '',
    stdout: collectLastStdout ? collectedBufferText(last.stdoutBuf) : '',
  };

  // Exit statuses: without pipefail only the LAST stage's status decides;
  // with pipefail the rightmost failing stage's does. But operational
  // failures (spawn error, timeout, output-limit kill) are not command
  // results — with a dead middle stage, the last one would "succeed" on
  // truncated input (e.g. tar|gpg writing an empty archive), so they
  // reject wherever they happen. allowFail covers exit codes/signals only.
  const stageOperational = (i: number): boolean => {
    const entry = all[i].launchedChild;
    return entry.spawnError !== null || entry.timedOut || entry.outputLimit;
  };
  const stageExitFailed = (i: number): boolean => {
    return settled[i].signal !== null || settled[i].code !== 0;
  };

  const operationalFailureIndex = all.findIndex((_, i) => stageOperational(i));
  let failureIndex = operationalFailureIndex;
  if (failureIndex < 0) {
    if (options.pipefail) {
      failureIndex = all.findLastIndex((_, i) => stageExitFailed(i));
    } else if (stageExitFailed(lastIndex)) {
      failureIndex = lastIndex;
    }
  }

  if (
    failureIndex >= 0 &&
    (stageOperational(failureIndex) || !options.allowFail)
  ) {
    const entry = all[failureIndex];
    throw new ExecError({
      argv: entry.argv,
      code: settled[failureIndex].code,
      outputLimit: entry.launchedChild.outputLimit,
      signal: settled[failureIndex].signal,
      spawnMessage: entry.launchedChild.spawnError?.message,
      stage: failureIndex,
      stderr:
        failureIndex === lastIndex
          ? lastResult.stderr
          : stageResults[failureIndex].stderr,
      stdout: failureIndex === lastIndex ? lastResult.stdout : '',
      timedOut: entry.launchedChild.timedOut,
    });
  }

  return { last: lastResult, stages: stageResults };
};

// Two readable streams into one writable; the destination ends only when BOTH
// sources ended (used for stderr:'merge' feeding the next pipe stage).
const pipeTwoTo = (
  firstSource: Readable,
  secondSource: Readable,
  destination: Writable,
): void => {
  let pending = 2;
  const markEnded = (source: Readable) => {
    let done = false;
    const finish = () => {
      if (done) {
        return;
      }
      done = true;

      if (--pending === 0) {
        try {
          destination.end();
        } catch {
          /* gone */
        }
      }
    };
    source.on('end', finish);
    source.on('close', finish);
    source.on('error', finish);
  };

  markEnded(firstSource);
  markEnded(secondSource);

  firstSource.on('error', doNothing);
  secondSource.on('error', doNothing);
  firstSource.pipe(destination, { end: false });
  secondSource.pipe(destination, { end: false });
};
