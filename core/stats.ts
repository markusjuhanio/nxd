// core/stats.ts — port of stats.inc: the daily query counts dnsdist writes
// to /var/lib/nxd-stats/YYYY-MM-DD.stats (lines "<user>/<profile> <q> <b>",
// plus "_all"). stats_drop (the writer side) lands with the jobs step.
import type { ServerContext } from './context.ts';

import { isReadableFile, readIfExists } from './fsx.ts';
import { daysAgoYmd } from './pure/format.ts';

export interface StatDayFile {
  day: number; // days before today (0 = today)
  path: string;
  ymd: string;
}

// stats.inc:8-16 — the per-day -r file list for today and the days before,
// in ascending age order (today first).
export function statsDayFiles(
  ctx: ServerContext,
  days: number,
  nowMs: number,
): StatDayFile[] {
  const out: StatDayFile[] = [];
  for (let i = 0; i < days; i++) {
    const ymd = daysAgoYmd(i, nowMs);
    const path = `${ctx.statsDir}/${ymd}.stats`;
    if (isReadableFile(path)) {
      out.push({ day: i, path, ymd });
    }
  }
  return out;
}

// stats.inc:15 — awk 'NF == 3 { q[$1] += $2; b[$1] += $3 }'. awk splits
// fields on whitespace runs and coerces numbers from the leading numeric
// prefix; both are mirrored (awkNum).
export function statsSum(
  ctx: ServerContext,
  days: number,
  nowMs: number,
): Map<string, { blocked: number; queries: number }> {
  const sums = new Map<string, { blocked: number; queries: number }>();
  for (const { path } of statsDayFiles(ctx, days, nowMs)) {
    const text = readIfExists(path);
    if (text === null) {
      continue;
    }
    for (const line of text.split('\n')) {
      const f = line.split(/\s+/).filter((s) => s !== '');
      if (f.length !== 3) {
        continue;
      }
      const cur = sums.get(f[0]) ?? { blocked: 0, queries: 0 };
      cur.queries += awkNum(f[1]);
      cur.blocked += awkNum(f[2]);
      sums.set(f[0], cur);
    }
  }
  return sums;
}

// awk numeric coercion of a field: leading numeric prefix, else 0.
function awkNum(s: string): number {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
}
