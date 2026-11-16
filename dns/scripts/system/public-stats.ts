#!/usr/bin/env node
// public-stats.ts — service totals (_all) for the public page, every
// minute (ports public-stats.sh): today, 7 days, 30 days and all time,
// plus the first day with stats. Kept in RAM (/run), served by Caddy at
// /stats.json only while the public page is on.
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  isStatsDayName,
  statsAllTime,
  statsSum,
} from '../../../core/dnsdist/stats.ts';
import { awkG6, cmpStr, localHm, localYmd } from '../../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { atomicWrite, isFile, rmForce } from '../../../core/runtime/fsx.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  const nowMs = ctx.nowMs ?? Date.now();
  const outDir = ctx.nxdPublicDir;
  const target = join(outDir, 'stats.json');
  // public-stats.sh:10 — page off → remove stats.json, exit 0;
  // set -e makes an rm failure exit 1
  if (!isFile(ctx.publicIndex)) {
    const reason = rmForce(target);
    if (reason !== null) {
      io.err.write(`rm: cannot remove '${target}': ${reason}\n`);
      return 1;
    }
    return 0;
  }
  // public-stats.sh:11
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  // public-stats.sh:12-13 — FIRST = earliest stats day name (else today)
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
  // public-stats.sh:15-19 — _all rows for 1/7/30 days via stats_sum
  const parts: string[] = [];
  for (const n of [1, 7, 30]) {
    const all = statsSum(ctx, n, nowMs).get('_all');
    parts.push(
      `{"q":${awkG6(all?.queries ?? 0)},"b":${awkG6(all?.blocked ?? 0)}}`,
    );
  }
  // public-stats.sh:21 — all time: every glob-matched daily file's _all
  const allTime = statsAllTime(ctx);
  parts.push(`{"q":${awkG6(allTime.queries)},"b":${awkG6(allTime.blocked)}}`);
  // public-stats.sh:24 — one JSON line, trailing newline
  const body = `{"updated":"${localHm(nowMs)}","from":"${first}","p":[${parts.join(',')}]}\n`;
  // public-stats.sh:23-26 — mktemp + chmod 644 + mv
  atomicWrite(target, body, 0o644);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
