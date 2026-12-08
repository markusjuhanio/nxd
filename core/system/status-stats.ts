// core/system/status-stats.ts — service totals (_all) for the public page, every
// minute: today, 7 days, 30 days and all time,
// plus the first day with stats. Kept in RAM (/run), served by Caddy at
// /stats.json only while the public page is on.
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import {
  isStatsDayFileName,
  readAllTimeStatsTotals,
  sumStatsByKey,
} from '../dnsdist/stats.ts';
import {
  compareStrings,
  formatLocalDate,
  formatLocalTime,
} from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, forceRemoveFile, isFile } from '../runtime/fsx.ts';

export const publicStats = (ctx: ServerContext): void => {
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const outDir = ctx.nxdPublicDir;
  const target = join(outDir, 'stats.json');

  // page off → remove stats.json, done; an rm failure exits non-zero
  // (NxdError → runMain)
  if (!isFile(ctx.publicIndex)) {
    const reason = forceRemoveFile(target);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
    }
    return;
  }

  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);

  // earliest stats day name (else today)
  let first = '';
  try {
    first =
      readdirSync(ctx.statsDir)
        .filter(isStatsDayFileName)
        .sort(compareStrings)[0]
        ?.slice(0, 10) ?? '';
  } catch {
    /* unreadable dir → empty */
  }
  if (first === '') {
    first = formatLocalDate(nowMs);
  }

  // _all rows for 1/7/30 days
  const parts: string[] = [];
  for (const n of [1, 7, 30]) {
    const all = sumStatsByKey(ctx, n, nowMs).get('_all');
    parts.push(`{"q":${all?.queries ?? 0},"b":${all?.blocked ?? 0}}`);
  }

  // all time: every glob-matched daily file's _all
  const allTime = readAllTimeStatsTotals(ctx);
  parts.push(`{"q":${allTime.queries},"b":${allTime.blocked}}`);

  // one JSON line, trailing newline, written atomically
  const body = `{"updated":"${formatLocalTime(nowMs)}","from":"${first}","p":[${parts.join(',')}]}\n`;
  atomicWrite(target, body, 0o644);
};
