// core/checks/since.ts — port of check-since.inc: the start of the
// reporting window is the later of "24 hours ago" and the last reset
// (/etc/check-reset, written by reset-logs). Also the one home of the
// kernel-log window fetch and the reset writer.
import { writeFileSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { localYmdHms } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface CheckSince {
  sinceDate: string; // '+%Y-%m-%d %H:%M:%S' — the journalctl --since argument
  sinceSec: number;
}

// check-since.inc:2-8. nowSec replaces `date +%s` (callers pass
// Math.floor(nowMs/1000)); the bash NOW env override is not ported — no S2
// caller sets it and sudo env_reset strips it anyway.
export const checkSince = (ctx: ServerContext, nowSec: number): CheckSince => {
  let since = nowSec - 86400;
  if (isReadableFile(ctx.checkReset)) {
    const raw = readIfExists(ctx.checkReset)?.trim();
    // bash: [ "$R" -gt "$SINCE" ] 2>/dev/null — a non-integer R is an
    // arithmetic error, suppressed, leaving SINCE unchanged. Only a plain
    // decimal can win (the file is written by `date +%s`).
    if (raw !== undefined && /^[0-9]+$/.test(raw)) {
      const r = Number(raw);
      if (r > since) {
        since = r;
      }
    }
  }
  return { sinceDate: localYmdHms(since * 1000), sinceSec: since };
};

// journalctl _TRANSPORT=kernel --since <since.sinceDate> — the one home for
// the kernel/firewall log window every check reads (the ports.ts line
// filters). Lines are returned split with the trailing empty element
// dropped; the run throws ExecError on failure — check-ports turns that
// into a nonzero exit, the reports catch it to an empty window (see the
// plan's Limits for the spawn-failure delta).
export const kernelJournal = async (
  ctx: ServerContext,
  since: CheckSince,
): Promise<string[]> => {
  const out = (
    await run(
      [bin.journalctl, '_TRANSPORT=kernel', '--since', since.sinceDate],
      { runner: ctx.runner },
    )
  ).stdout;
  const lines = out.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
};

// The window both reports share: the checkSince start plus the kernel
// journal over it. A dead journalctl tolerates to an empty window like
// the invisible mid-pipe stage did in bash (the plan's spawn-level
// delta) — same `.catch(() => [])` every caller had.
export const checkWindow = async (
  ctx: ServerContext,
  nowMs: number,
): Promise<{ kernel: string[]; since: CheckSince }> => {
  const since = checkSince(ctx, Math.floor(nowMs / 1000));
  const kernel = await kernelJournal(ctx, since).catch(() => []);
  return { kernel, since };
};

// reset-logs.sh:5-6 — `date +%s > /etc/check-reset`; the 'counters reset:'
// message is rendered by the command.
export const resetCheckWindow = (ctx: ServerContext): number => {
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  writeFileSync(ctx.checkReset, `${nowSec}\n`);
  return nowSec;
};
