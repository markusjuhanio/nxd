// core/checks/since.ts — the start of the reporting window: the later
// of "24 hours ago" and the last reset (/etc/check-reset, written by
// reset-logs). Also the one home of the kernel-log window fetch and
// the reset writer.
import { writeFileSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { formatLocalDateTime } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface CheckWindowStart {
  startDateText: string; // 'YYYY-MM-DD HH:MM:SS' — the journalctl --since argument
  startSeconds: number;
}

// nowSeconds is the caller's clock (callers pass
// Math.floor(nowMilliseconds/1000))
export const readCheckWindowStart = (
  context: ServerContext,
  nowSeconds: number,
): CheckWindowStart => {
  let startSeconds = nowSeconds - 86400;
  if (isReadableFile(context.checkReset)) {
    const raw = readIfExists(context.checkReset)?.trim();
    // a non-integer file content leaves the window unchanged — only a
    // plain decimal can win (the file is written as epoch seconds).
    if (raw !== undefined && /^[0-9]+$/.test(raw)) {
      const resetSeconds = Number(raw);
      if (resetSeconds > startSeconds) {
        startSeconds = resetSeconds;
      }
    }
  }
  return {
    startDateText: formatLocalDateTime(startSeconds * 1000),
    startSeconds,
  };
};

// journalctl _TRANSPORT=kernel --since <window.startDateText> — the
// one home for the kernel/firewall log window every check reads. A
// failed run throws ExecError; callers decide whether to degrade to an
// empty window.
export const readKernelJournalLines = async (
  context: ServerContext,
  window: CheckWindowStart,
): Promise<string[]> => {
  const journalOutput = (
    await run(
      [
        programPaths.journalctl,
        '_TRANSPORT=kernel',
        '--since',
        window.startDateText,
      ],
      { runner: context.dependencies.runner },
    )
  ).stdout;

  const lines = journalOutput.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }

  return lines;
};

// the window both reports share: the start plus the kernel journal
// over it. A dead journalctl degrades to an empty window.
export const readCheckWindow = async (
  context: ServerContext,
  nowMilliseconds: number,
): Promise<{ kernel: string[]; start: CheckWindowStart }> => {
  const start = readCheckWindowStart(
    context,
    Math.floor(nowMilliseconds / 1000),
  );
  const kernel = await readKernelJournalLines(context, start).catch(() => []);
  return { kernel, start };
};

// writes the epoch second to /etc/check-reset; the 'counters reset:'
// message is rendered by the command.
export const resetCheckWindow = (context: ServerContext): number => {
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  writeFileSync(context.checkReset, `${nowSeconds}\n`);
  return nowSeconds;
};
