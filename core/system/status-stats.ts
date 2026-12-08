// core/system/status-stats.ts — service totals (_all) for the public
// page, every minute: today, 7 days, 30 days and all time, plus the
// first day with stats. Kept in RAM (/run), served by Caddy at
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

export const writePublicStats = (context: ServerContext): void => {
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const outputDirectory = context.nxdPublicDir;
  const target = join(outputDirectory, 'stats.json');

  // page off → remove stats.json, done; an rm failure exits non-zero
  if (!isFile(context.publicIndex)) {
    const reason = forceRemoveFile(target);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
    }
    return;
  }

  mkdirSync(outputDirectory, { recursive: true });
  chmodSync(outputDirectory, 0o755);

  // earliest stats day name (else today)
  let firstStatsDate = '';
  try {
    firstStatsDate =
      readdirSync(context.statsDir)
        .filter(isStatsDayFileName)
        .sort(compareStrings)[0]
        ?.slice(0, 10) ?? '';
  } catch {
    /* unreadable dir → empty */
  }
  if (firstStatsDate === '') {
    firstStatsDate = formatLocalDate(nowMilliseconds);
  }

  // _all rows for 1/7/30 days
  const parts: string[] = [];
  for (const dayCount of [1, 7, 30]) {
    const totals = sumStatsByKey(context, dayCount, nowMilliseconds).get(
      '_all',
    );
    parts.push(`{"q":${totals?.queries ?? 0},"b":${totals?.blocked ?? 0}}`);
  }

  // all time: every glob-matched daily file's _all
  const allTime = readAllTimeStatsTotals(context);
  parts.push(`{"q":${allTime.queries},"b":${allTime.blocked}}`);

  // one JSON line, trailing newline, written atomically
  const outputText = `{"updated":"${formatLocalTime(nowMilliseconds)}","from":"${firstStatsDate}","p":[${parts.join(',')}]}\n`;
  atomicWrite(target, outputText, 0o644);
};
