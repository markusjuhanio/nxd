// core/checks/since.ts — the start of the reporting window is the
// later of "24 hours ago" and the last reset (/etc/check-reset,
// written by reset-logs). Also the one home of the kernel-log window
// fetch and the reset writer.
import { writeFileSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { formatLocalDateTime } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface CheckSince {
  sinceDate: string; // 'YYYY-MM-DD HH:MM:SS' — the journalctl --since argument
  sinceSec: number;
}

// nowSec is the caller's clock (callers pass Math.floor(nowMs/1000))
export const checkSince = (ctx: ServerContext, nowSec: number): CheckSince => {
  let since = nowSec - 86400;
  if (isReadableFile(ctx.checkReset)) {
    const raw = readIfExists(ctx.checkReset)?.trim();
    // a non-integer file content leaves the window unchanged — only a
    // plain decimal can win (the file is written as epoch seconds).
    if (raw !== undefined && /^[0-9]+$/.test(raw)) {
      const r = Number(raw);
      if (r > since) {
        since = r;
      }
    }
  }
  return { sinceDate: formatLocalDateTime(since * 1000), sinceSec: since };
};

// journalctl _TRANSPORT=kernel --since <since.sinceDate> — the one
// home for the kernel/firewall log window every check reads (the
// ports.ts line filters). Lines are returned split with the trailing
// empty element dropped; the run throws ExecError on failure — the
// command exits non-zero, the reports catch it to an empty window.
export const kernelJournal = async (
  ctx: ServerContext,
  since: CheckSince,
): Promise<string[]> => {
  const out = (
    await run(
      [
        programPaths.journalctl,
        '_TRANSPORT=kernel',
        '--since',
        since.sinceDate,
      ],
      { runner: ctx.dependencies.runner },
    )
  ).stdout;

  const lines = out.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }

  return lines;
};

// The window both reports share: the checkSince start plus the kernel
// journal over it. A dead journalctl tolerates to an empty window.
export const checkWindow = async (
  ctx: ServerContext,
  nowMs: number,
): Promise<{ kernel: string[]; since: CheckSince }> => {
  const since = checkSince(ctx, Math.floor(nowMs / 1000));
  const kernel = await kernelJournal(ctx, since).catch(() => []);
  return { kernel, since };
};

// writes the epoch second to /etc/check-reset; the 'counters reset:'
// message is rendered by the command.
export const resetCheckWindow = (ctx: ServerContext): number => {
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  writeFileSync(ctx.checkReset, `${nowSec}\n`);
  return nowSec;
};
