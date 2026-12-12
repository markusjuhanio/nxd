import type { Readable, Writable } from 'node:stream';

import type {
  LaunchedChild,
  Runner,
  RunResult,
  StandardErrorOption,
  StandardStreamOption,
} from './exec.ts';

import {
  assertProgramArguments,
  attachMergedStderr,
  collectedBufferText,
  doNothing,
  ExecError,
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

const endStreamQuietly = (stream: Writable | null | undefined): void => {
  try {
    stream?.end();
  } catch {
    // already gone
  }
};

const connectPipeStage = (
  current: LaunchedChild,
  next: LaunchedChild,
  mergeStderr: boolean,
): void => {
  const source = current.child.stdout;
  const destination = next.child.stdin;
  if (!source || !destination) {
    // close the next stdin and cut a started writer after a spawn failure.
    try {
      source?.destroy();
    } catch {
      // already gone
    }
    endStreamQuietly(destination);
    return;
  }

  source.on('error', doNothing);
  destination.on('error', doNothing);

  const stageStderr = current.child.stderr;
  const mergedStderr = mergeStderr ? stageStderr : null;
  if (mergedStderr) {
    pipeTwoSourcesTo(source, mergedStderr, destination);
  } else {
    stageStderr?.on('error', doNothing);
    source.pipe(destination);
  }

  // cut the feed when the destination dies, so the writer exits instead
  // of blocking on a dead pipe.
  const destinationClosed = () => {
    source.destroy();
    mergedStderr?.destroy();
  };
  next.child.on('close', destinationClosed);
  next.child.on('error', destinationClosed);
  destination.on('error', destinationClosed);

  // end the destination when the source dies before stream end.
  current.child.on('error', () => {
    endStreamQuietly(destination);
  });
};

const hasOperationalFailure = (stage: LaunchedChild): boolean => {
  return stage.spawnError !== null || stage.timedOut || stage.outputLimit;
};

const findFailureStageIndex = (
  launchedStages: readonly { launchedChild: LaunchedChild }[],
  settled: readonly { code: number | null; signal: NodeJS.Signals | null }[],
  pipefail: boolean,
): number => {
  const operationalFailureIndex = launchedStages.findIndex((stage) =>
    hasOperationalFailure(stage.launchedChild),
  );
  if (operationalFailureIndex >= 0) {
    return operationalFailureIndex;
  }
  const hasExitStatusFailure = (index: number): boolean => {
    return settled[index].signal !== null || settled[index].code !== 0;
  };
  if (pipefail) {
    return launchedStages.findLastIndex((_, index) =>
      hasExitStatusFailure(index),
    );
  }
  const lastIndex = launchedStages.length - 1;
  return hasExitStatusFailure(lastIndex) ? lastIndex : -1;
};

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

  interface LaunchedStage {
    argv: string[];
    launchedChild: LaunchedChild;
  }
  const launchedStages: LaunchedStage[] = [];

  for (let index = 0; index < stages.length; index++) {
    const isFirst = index === 0;
    const isLast = index === lastIndex;
    let stdinKind: 'ignore' | 'inherit' | 'pipe' = 'pipe';
    if (isFirst && options.input === undefined) {
      stdinKind = options.first?.stdin ?? 'ignore';
    }
    let stdoutKind: 'pipe' | 'inherit' | 'ignore' = 'pipe';
    if (isLast && lastStdoutMode !== 'capture') {
      stdoutKind = lastStdoutMode;
    }
    launchedStages.push({
      argv: stages[index],
      launchedChild: launchChild({
        argv: stages[index],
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
        stdout: stdoutKind,
        timeoutMs,
      }),
    });
  }

  // connect each stage's stdout to the next stage's stdin.
  for (let index = 0; index < lastIndex; index++) {
    connectPipeStage(
      launchedStages[index].launchedChild,
      launchedStages[index + 1].launchedChild,
      stderrMode === 'merge',
    );
  }

  // the last stage's merged stderr joins its own stdout destination.
  const last = launchedStages[lastIndex].launchedChild;
  if (stderrMode === 'merge') {
    attachMergedStderr(last, collectLastStdout, lastStdoutMode === 'inherit');
  }

  const settled = await Promise.all(
    launchedStages.map((stage) => stage.launchedChild.done),
  );

  const stageResults: PipeStageResult[] = launchedStages.map(
    (stage, index) => ({
      code: settled[index].code,
      signal: settled[index].signal,
      stderr:
        stderrMode === 'capture'
          ? collectedBufferText(stage.launchedChild.stderrBuf)
          : '',
    }),
  );
  const lastResult: RunResult = {
    code: settled[lastIndex].code,
    signal: settled[lastIndex].signal,
    stderr: stderrMode === 'capture' ? collectedBufferText(last.stderrBuf) : '',
    stdout: collectLastStdout ? collectedBufferText(last.stdoutBuf) : '',
  };

  // operational failures reject on any stage. exit-status failures follow
  // pipefail: the last stage decides by default, or the rightmost failure.
  const failureIndex = findFailureStageIndex(
    launchedStages,
    settled,
    options.pipefail === true,
  );

  if (
    failureIndex >= 0 &&
    (hasOperationalFailure(launchedStages[failureIndex].launchedChild) ||
      !options.allowFail)
  ) {
    const stage = launchedStages[failureIndex];
    throw new ExecError({
      argv: stage.argv,
      code: settled[failureIndex].code,
      outputLimit: stage.launchedChild.outputLimit,
      signal: settled[failureIndex].signal,
      spawnMessage: stage.launchedChild.spawnError?.message,
      stage: failureIndex,
      stderr:
        failureIndex === lastIndex
          ? lastResult.stderr
          : stageResults[failureIndex].stderr,
      stdout: failureIndex === lastIndex ? lastResult.stdout : '',
      timedOut: stage.launchedChild.timedOut,
    });
  }

  return { last: lastResult, stages: stageResults };
};

const watchStreamEnd = (source: Readable, onDone: () => void): void => {
  let done = false;
  const finish = () => {
    if (done) {
      return;
    }
    done = true;
    onDone();
  };
  source.on('end', finish);
  source.on('close', finish);
  source.on('error', finish);
};

// pipes two readable streams into one writable stream. the destination ends
// only after both sources end.
const pipeTwoSourcesTo = (
  firstSource: Readable,
  secondSource: Readable,
  destination: Writable,
): void => {
  let pending = 2;
  const markEnded = () => {
    pending -= 1;
    if (pending === 0) {
      endStreamQuietly(destination);
    }
  };

  watchStreamEnd(firstSource, markEnded);
  watchStreamEnd(secondSource, markEnded);

  firstSource.on('error', doNothing);
  secondSource.on('error', doNothing);
  firstSource.pipe(destination, { end: false });
  secondSource.pipe(destination, { end: false });
};
