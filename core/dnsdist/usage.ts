// usage.ts — query and block usage data: the typed read behind the usage
// command, later consumed by the API. Aggregation sums the per-day stats
// files over the store's account/user/profile → account map plus the
// rate-limit refusal counters. Stats-off rows keep their totals and flag so
// the printer can dash them. During the 90-day retention window a stats row
// may still carry the legacy underscore account/user key; getUsage merges it
// into the same profile's totals.
import type { ServerContext } from '../runtime/context.ts';
import type { RateLimitStats } from './ratelimit.ts';
import type { StatsTotals } from './stats.ts';

import {
  formatDateDaysAgo,
  legacyProfileKey,
  profileKey,
} from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { readProfiles } from '../users/users.ts';
import { readRateLimit } from './ratelimit.ts';
import { listStatsDayFiles, sumStatsByKey } from './stats.ts';

export interface UsageRow {
  blocked: number;
  key: string; // "<account>/<user>/<profile>"
  queries: number;
  statsOff: boolean;
}

export interface UsageAccount {
  account: string; // Missing or empty account maps to 'unknown'.
  blocked: number;
  queries: number;
  rows: UsageRow[];
}

export interface UsageData {
  accounts: UsageAccount[]; // First-seen store-row order; callers sort.
  days: number;
  firstDay: string | null; // Oldest existing stats date; null means no data.
  limits: RateLimitStats;
  total: StatsTotals;
  windowStart: string; // Date a full window would start at (days - 1 ago).
}

// Return the usage report's data: per-account query/block sums with
// per-key rows, the _all total and the refusal counters.
export const getUsage = (
  context: ServerContext,
  days: number,
  accountId?: string,
): UsageData => {
  if (!Number.isInteger(days) || days < 1) {
    throw new NxdError('invalid', 'days must be a number, at least 1');
  }

  if (accountId !== undefined && accountId === '') {
    throw new NxdError('invalid', 'accountId must be a non-empty string');
  }

  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();

  // The oldest existing day in the window; null means no data.
  const statsFiles = listStatsDayFiles(context, days, nowMilliseconds);
  const firstDay =
    statsFiles.length === 0 ? null : statsFiles[statsFiles.length - 1].date;

  // The stats-off set over the store's profile rows in sequence order,
  // keyed by the current slash-separated account/user/profile form.
  const statsOffKeys = new Set<string>();
  for (const profileRow of readProfiles(context, accountId)) {
    if (profileRow.statsOff) {
      statsOffKeys.add(
        profileKey(profileRow.acct, profileRow.user, profileRow.profile),
      );
    }
  }

  const totalsByKey = sumStatsByKey(context, days, nowMilliseconds);

  const sumForKey = (key: string): { blocked: number; queries: number } =>
    totalsByKey.get(key) ?? { blocked: 0, queries: 0 };

  // Per-account totals plus one row per user/profile key. The row's totals
  // merge the current and legacy stats keys.
  const accountsByName = new Map<string, UsageAccount>();
  const seenRows = new Set<string>();
  for (const profileRow of readProfiles(context, accountId)) {
    const rowKey = profileKey(
      profileRow.acct,
      profileRow.user,
      profileRow.profile,
    );
    if (seenRows.has(rowKey)) {
      continue;
    }
    seenRows.add(rowKey);

    const legacyKey = legacyProfileKey(
      profileRow.acct,
      profileRow.user,
      profileRow.profile,
    );
    const currentTotals = sumForKey(rowKey);
    const legacyTotals = sumForKey(legacyKey);
    const mergedTotals = {
      blocked: currentTotals.blocked + legacyTotals.blocked,
      queries: currentTotals.queries + legacyTotals.queries,
    };

    const accountName = profileRow.acct === '' ? 'unknown' : profileRow.acct;
    let accountBucket = accountsByName.get(accountName);
    if (accountBucket === undefined) {
      accountBucket = {
        account: accountName,
        blocked: 0,
        queries: 0,
        rows: [],
      };
      accountsByName.set(accountName, accountBucket);
    }
    accountBucket.queries += mergedTotals.queries;
    accountBucket.blocked += mergedTotals.blocked;
    accountBucket.rows.push({
      blocked: mergedTotals.blocked,
      key: rowKey,
      queries: mergedTotals.queries,
      statsOff: statsOffKeys.has(rowKey),
    });
  }

  // handle scoping if accountId is present, otherwise default to totals
  const scopedTotal = { ...sumForKey('_all') };
  let scopedLimits = { ...readRateLimit(context) };

  if (accountId) {
    // The scoped total sums every stats key under the account's prefix —
    // current `acct/` and legacy `acct_` forms — so deleted profiles still
    // count. Stats-off queries live only in _all and cannot be split per
    // account, so they stay out of the scoped total.
    let queries = 0;
    let blocked = 0;
    for (const [key, totals] of totalsByKey) {
      if (key.startsWith(`${accountId}/`) || key.startsWith(`${accountId}_`)) {
        queries += totals.queries;
        blocked += totals.blocked;
      }
    }
    scopedTotal.queries = queries;
    scopedTotal.blocked = blocked;

    const entriesPerAccount = scopedLimits.entries.filter((v) =>
      v.key.startsWith(`${accountId}/`),
    );

    scopedLimits = {
      ...scopedLimits,
      entries: entriesPerAccount,
      ip: 0,
      user: entriesPerAccount.reduce((acc, val) => acc + Number(val.value), 0),
    };
  }

  // The rate-limit refusal counters.
  return {
    accounts: [...accountsByName.values()],
    days,
    firstDay,
    limits: scopedLimits,
    total: scopedTotal,
    windowStart: formatDateDaysAgo(days - 1, nowMilliseconds),
  };
};
