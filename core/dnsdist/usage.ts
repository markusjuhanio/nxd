// usage.ts — query/block usage data: the typed read behind the usage
// command, later consumed by the API. Aggregation is
// stats's per-day sums over the store's acct/user/profile → acct map
// plus the ratelimit refusal counters; stats-off rows keep their
// totals and flag so the printer can dash them. During the 90-day
// retention window a stats row may still carry the legacy
// 'acct_user/profile' key — getUsage merges it into the same
// profile's totals.
import type { ServerContext } from '../runtime/context.ts';
import type { RatelimitStats } from './ratelimit.ts';
import type { StatTotals } from './stats.ts';

import { formatDateDaysAgo, legacyProfileKey } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { storeProfiles } from '../users/users.ts';
import { readRatelimit } from './ratelimit.ts';
import { statsDayFiles, statsSum } from './stats.ts';

export interface UsageRow {
  blocked: number;
  key: string; // "<acct>/<user>/<profile>"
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
  accounts: UsageAccount[]; // first-seen store-row order — callers sort
  days: number;
  firstDay: string | null; // oldest existing stats ymd; null = no data
  limits: RatelimitStats;
  total: StatTotals;
  windowStart: string; // ymd a full window would start at (days-1 ago)
}

// The usage report's data: per-account query/block sums
// with per-key rows, the _all total and the refusal counters.
export const getUsage = (ctx: ServerContext, days: number): UsageData => {
  if (!Number.isInteger(days) || days < 1) {
    throw new NxdError('invalid', 'days must be a number, at least 1');
  }

  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();

  // the window's oldest existing day (null = no data)
  const files = statsDayFiles(ctx, days, nowMs);
  const firstDay = files.length === 0 ? null : files[files.length - 1].ymd;

  // the stats-off set over the store's profile rows in seq order,
  // keyed by the current 'acct/user/profile' form
  const off = new Set<string>();
  for (const r of storeProfiles(ctx)) {
    if (r.statsOff) {
      off.add(`${r.acct}/${r.user}/${r.profile}`);
    }
  }

  const sums = statsSum(ctx, days, nowMs);

  const sumOf = (k: string): { blocked: number; queries: number } =>
    sums.get(k) ?? { blocked: 0, queries: 0 };

  // per-account totals plus one row per user/profile key; the row's
  // totals merge the current and the legacy stats key.
  const byAcct = new Map<string, UsageAccount>();
  const seenRows = new Set<string>();
  for (const r of storeProfiles(ctx)) {
    const k = `${r.acct}/${r.user}/${r.profile}`;
    if (seenRows.has(k)) {
      continue;
    }
    seenRows.add(k);

    const legacy = legacyProfileKey(r.acct, r.user, r.profile);
    const s = sumOf(k);
    const l = sumOf(legacy);
    const merged = {
      blocked: s.blocked + l.blocked,
      queries: s.queries + l.queries,
    };

    const a = r.acct === '' ? 'unknown' : r.acct;
    let bucket = byAcct.get(a);
    if (bucket === undefined) {
      bucket = { account: a, blocked: 0, queries: 0, rows: [] };
      byAcct.set(a, bucket);
    }
    bucket.queries += merged.queries;
    bucket.blocked += merged.blocked;
    bucket.rows.push({
      blocked: merged.blocked,
      key: k,
      queries: merged.queries,
      statsOff: off.has(k),
    });
  }

  // ratelimit refusal counters
  return {
    accounts: [...byAcct.values()],
    days,
    firstDay,
    limits: readRatelimit(ctx),
    total: sumOf('_all'),
    windowStart: formatDateDaysAgo(days - 1, nowMs),
  };
};
