import type { ServerContext } from '../runtime/context.ts';
import type { RateLimitStats } from './ratelimit.ts';
import type { StatsTotals } from './stats.ts';

import { formatDateDaysAgo, profileKey } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { readProfiles } from '../users/users.ts';
import { readRateLimit } from './ratelimit.ts';
import { listStatsDayFiles, sumStatsByKey } from './stats.ts';

export interface UsageRow {
  blocked: number;
  key: string; // "<account>/<user>/<profile>"
  queries: number;
  statsOff: boolean;
  threats: number;
}

export interface UsageAccount {
  account: string; // missing or empty account maps to 'unknown'.
  blocked: number;
  queries: number;
  rows: UsageRow[];
  threats: number;
}

export interface UsageData {
  accounts: UsageAccount[]; // first-seen store-row order; callers sort.
  days: number;
  firstDay: string | null; // oldest existing stats date; null means no data.
  limits: RateLimitStats;
  total: StatsTotals;
  windowStart: string; // date a full window would start at (days - 1 ago).
}

// return the usage report's data: per-account query/block sums with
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

  // the oldest existing day in the window; null means no data.
  const statsFiles = listStatsDayFiles(context, days, nowMilliseconds);
  const firstDay =
    statsFiles.length === 0 ? null : statsFiles[statsFiles.length - 1].date;

  const profileRows = readProfiles(context, accountId);
  const totalsByKey = sumStatsByKey(context, days, nowMilliseconds);

  const sumForKey = (key: string): StatsTotals => {
    return totalsByKey.get(key) ?? { blocked: 0, queries: 0, threats: 0 };
  };

  // per-account totals plus one row per user/profile key.
  const accountsByName = new Map<string, UsageAccount>();
  const seenRows = new Set<string>();
  for (const profileRow of profileRows) {
    const rowKey = profileKey(
      profileRow.acct,
      profileRow.user,
      profileRow.profile,
    );
    if (seenRows.has(rowKey)) {
      continue;
    }
    seenRows.add(rowKey);

    const rowTotals = sumForKey(rowKey);

    const accountName = profileRow.acct === '' ? 'unknown' : profileRow.acct;
    let accountBucket = accountsByName.get(accountName);
    if (accountBucket === undefined) {
      accountBucket = {
        account: accountName,
        blocked: 0,
        queries: 0,
        rows: [],
        threats: 0,
      };
      accountsByName.set(accountName, accountBucket);
    }
    accountBucket.queries += rowTotals.queries;
    accountBucket.blocked += rowTotals.blocked;
    accountBucket.threats += rowTotals.threats;
    accountBucket.rows.push({
      blocked: rowTotals.blocked,
      key: rowKey,
      queries: rowTotals.queries,
      statsOff: profileRow.statsOff,
      threats: rowTotals.threats,
    });
  }

  // scope to one account when accountId is present; unscoped, the total is
  // `_all` and the limits are the full readRateLimit result.
  const windowStart = formatDateDaysAgo(days - 1, nowMilliseconds);
  const fullLimits = readRateLimit(context);
  if (accountId === undefined) {
    return {
      accounts: [...accountsByName.values()],
      days,
      firstDay,
      limits: { ...fullLimits },
      total: { ...sumForKey('_all') },
      windowStart,
    };
  }

  // the scoped total sums every stats key under the account's `acct/`
  // prefix — deleted profiles still count. stats-off queries live only
  // in _all and cannot be split per account, so they stay out of the
  // scoped total.
  let queries = 0;
  let blocked = 0;
  let threats = 0;
  for (const [key, totals] of totalsByKey) {
    if (key.startsWith(`${accountId}/`)) {
      queries += totals.queries;
      blocked += totals.blocked;
      threats += totals.threats;
    }
  }

  const entriesPerAccount = fullLimits.entries.filter((entry) =>
    entry.key.startsWith(`${accountId}/`),
  );

  return {
    accounts: [...accountsByName.values()],
    days,
    firstDay,
    limits: {
      entries: entriesPerAccount,
      ip: 0,
      user: entriesPerAccount.reduce(
        (sum, entry) => sum + Number(entry.value),
        0,
      ),
    },
    total: { blocked, queries, threats },
    windowStart,
  };
};
