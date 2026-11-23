// core/system/status-stats.ts — service totals (_all) for the public page, every
// minute (ports public-stats): today, 7 days, 30 days and all time,
// plus the first day with stats. Kept in RAM (/run), served by Caddy at
// /stats.json only while the public page is on.
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { isStatsDayName, statsAllTime, statsSum } from '../dnsdist/stats.ts';
import { cmpStr, localHm, localYmd } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, isFile, rmForce } from '../runtime/fsx.ts';

export const publicStats = (ctx: ServerContext): void => {
  const nowMs = ctx.nowMs ?? Date.now();
  const outDir = ctx.nxdPublicDir;
  const target = join(outDir, 'stats.json');
  // page off → remove stats.json, done; set -e
  // makes an rm failure exit non-zero (NxdError → runMain)
  if (!isFile(ctx.publicIndex)) {
    const reason = rmForce(target);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
    }
    return;
  }
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  // FIRST = earliest stats day name (else today)
  let first = '';
  try {
    first =
      readdirSync(ctx.statsDir)
        .filter(isStatsDayName)
        .sort(cmpStr)[0]
        ?.slice(0, 10) ?? '';
  } catch {
    /* ls 2>/dev/null → empty */
  }
  if (first === '') {
    first = localYmd(nowMs);
  }
  // _all rows for 1/7/30 days via stats_sum
  const parts: string[] = [];
  for (const n of [1, 7, 30]) {
    const all = statsSum(ctx, n, nowMs).get('_all');
    parts.push(`{"q":${all?.queries ?? 0},"b":${all?.blocked ?? 0}}`);
  }
  // all time: every glob-matched daily file's _all
  const allTime = statsAllTime(ctx);
  parts.push(`{"q":${allTime.queries},"b":${allTime.blocked}}`);
  // one JSON line, trailing newline
  const body = `{"updated":"${localHm(nowMs)}","from":"${first}","p":[${parts.join(',')}]}\n`;
  // mktemp + chmod 644 + mv
  atomicWrite(target, body, 0o644);
};
