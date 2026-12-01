// exec-pipe.ts — the pipeline runner: stage[i].stdout feeds stage[i+1].stdin,
// bash pipefail semantics, stderr 'merge' routing. Shares exec.ts's launch
// internals; the contract lives in "exec.ts API" — docs/ki/core/01-shared-core.md.

import type { Readable, Writable } from 'node:stream';

import type {
  Launched,
  Runner,
  RunResult,
  StderrOpt,
  StdioOpt,
} from './exec.ts';

import { ExecError } from './exec.ts';
import {
  assertArgv,
  launch,
  mergedEnv,
  nodeRunner,
  noop,
  overflow,
  push,
  stderrStdio,
  text,
} from './exec.ts';

export interface PipeStageResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string; // that stage's stderr when opts.stderr === 'capture', else ''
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
  last?: { stdout?: StdioOpt }; // default 'capture'
  maxBufferBytes?: number; // per captured stream (last stdout, captured stderrs)
  pipefail?: boolean; // default false: only the last stage's exit status decides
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

  // wire stage[i] stdout → stage[i+1] stdin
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
      // stderr 'merge': this stage's stderr joins the stream going downstream
      pipeTwoTo(src, stageErr, dst);
    } else {
      all[i].l.child.stderr?.on('error', noop);
      src.pipe(dst);
    }

    // if the destination dies or its stdin fails, cut the feed: the writer
    // then dies of SIGPIPE instead of blocking on a dead pipe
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

  // Exit statuses: without pipefail only the LAST stage's status decides;
  // with pipefail the rightmost failing stage's does. But operational
  // failures (spawn error, timeout, output-limit kill) are not command
  // results — with a dead middle stage, the last one would "succeed" on
  // truncated input (e.g. tar|gpg writing an empty archive), so they
  // reject wherever they happen. allowFail covers exit codes/signals only.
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
