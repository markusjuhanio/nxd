// usage.ts — query/block usage data: the typed read behind the usage
// command (ports usage.sh), later consumed by the API. Aggregation is
// stats.inc's per-day sums over the store's user/profile → acct map
// (the users.lua rows since b3-2) plus the ratelimit.inc refusal
// counters; stats-off rows keep their totals and flag so the printer
// can dash them (core/commands split, step 1).
import type { ServerContext } from '../runtime/context.ts';
import type { RatelimitStats } from './ratelimit.ts';
import type { StatTotals } from './stats.ts';

import { daysAgoYmd } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { storeProfiles } from '../users/users.ts';
import { readRatelimit } from './ratelimit.ts';
import { statsDayFiles, statsSum } from './stats.ts';

export interface UsageRow {
  blocked: number;
  key: string; // "<user>/<profile>"
  queries: number;
  statsOff: boolean;
}

export interface UsageAccount {
  account: string; // acctOf mapping: missing/empty acct → 'unknown'
  blocked: number;
  queries: number;
  rows: UsageRow[];
}

export interface UsageData {
  accounts: UsageAccount[]; // first-seen users.lua order — callers sort
  days: number;
  firstDay: string | null; // oldest existing stats ymd; null = no data
  limits: RatelimitStats;
  total: StatTotals;
  windowStart: string; // ymd a full window would start at (days-1 ago)
}

// The usage report's data (usage.sh:8-55): per-account query/block sums
// with per-key rows, the _all total and the refusal counters.
export const getUsage = (ctx: ServerContext, days: number): UsageData => {
  if (!Number.isInteger(days) || days < 1) {
    throw new NxdError('invalid', 'days must be a number, at least 1');
  }
  const nowMs = ctx.nowMs ?? Date.now();
  // usage.sh:9-16 — the window's oldest existing day (null = no data)
  const files = statsDayFiles(ctx, days, nowMs);
  const firstDay = files.length === 0 ? null : files[files.length - 1].ymd;
  // usage.sh:17-22 — ACC (user/profile → acct) and OFF (stats=false)
  // maps over the store's profile rows in seq (file) order (b3-2)
  const acc = new Map<string, string>();
  const off = new Set<string>();
  for (const r of storeProfiles(ctx)) {
    const k = `${r.user}/${r.profile}`;
    acc.set(k, r.acct);
    if (r.statsOff) {
      off.add(k);
    }
  }
  const sums = statsSum(ctx, days, nowMs);
  const acctOf = (k: string): string => {
    const a = acc.get(k);
    return a === undefined || a === '' ? 'unknown' : a;
  };
  const sumOf = (k: string): { blocked: number; queries: number } =>
    sums.get(k) ?? { blocked: 0, queries: 0 };
  // usage.sh:33-46 — per-account totals plus one row per user/profile key
  const byAcct = new Map<string, UsageAccount>();
  for (const k of acc.keys()) {
    const a = acctOf(k);
    const s = sumOf(k);
    let bucket = byAcct.get(a);
    if (bucket === undefined) {
      bucket = { account: a, blocked: 0, queries: 0, rows: [] };
      byAcct.set(a, bucket);
    }
    bucket.queries += s.queries;
    bucket.blocked += s.blocked;
    bucket.rows.push({
      blocked: s.blocked,
      key: k,
      queries: s.queries,
      statsOff: off.has(k),
    });
  }
  // usage.sh:53-55 — ratelimit.inc refusal counters
  return {
    accounts: [...byAcct.values()],
    days,
    firstDay,
    limits: readRatelimit(ctx),
    total: sumOf('_all'),
    windowStart: daysAgoYmd(days - 1, nowMs),
  };
};
