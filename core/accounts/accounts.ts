// core/accounts/accounts.ts — account reads from the SQLite store:
// user/profile counts and the per-account rows come from the profiles
// table, the shared limit from the limits table.
import type { ServerContext } from '../runtime/context.ts';
import type { AccountRow, ProfileRow } from '../store/db.ts';

import { limitValue, storeLimits } from '../dnsdist/limits.ts';
import { userKey } from '../pure/format.ts';
import { isValidAccountId } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { getAccountRow, listAccountRows } from '../store/entities.ts';
import { storeProfiles } from '../users/users.ts';

// ctx-level readers so callers do not each wire readStore: a missing
// store degrades to an empty set.
export const accountRows = (ctx: ServerContext): AccountRow[] => {
  return readStore(ctx.dataDb, listAccountRows) ?? [];
};

export const accountRow = (
  ctx: ServerContext,
  id: string,
): AccountRow | null => {
  return readStore(ctx.dataDb, (db) => getAccountRow(db, id)) ?? null;
};

// ---------- typed read functions ----------

export interface AccountSummary {
  account: string;
  contact: string;
  limit: string | undefined; // the @account shared limit
  maxProfiles: string;
  maxUsers: string;
  profileCount: number;
  userCount: number;
}

// Counts one account's profile rows: every row counts as a profile
// (even a row without a user), users counts the distinct user names.
export const accountRowStats = (
  rows: readonly ProfileRow[],
  acct: string,
): { profiles: number; users: number } => {
  const users = new Set<string>();
  let profiles = 0;
  for (const p of rows) {
    if (p.acct !== acct) {
      continue;
    }
    profiles += 1;
    if (p.user !== '') {
      users.add(p.user);
    }
  }
  return { profiles, users: users.size };
};

// Data for show-accounts: one summary per account row, in store order.
// Quota and contact fields pass through unchanged.
export const listAccounts = (ctx: ServerContext): AccountSummary[] => {
  const limits = storeLimits(ctx);
  const profiles = storeProfiles(ctx);

  return accountRows(ctx).map((r) => {
    const stats = accountRowStats(profiles, r.id);

    return {
      account: r.id,
      contact: r.contact,
      limit: limitValue(limits, `@${r.id}`),
      maxProfiles: r.maxProfiles,
      maxUsers: r.maxUsers,
      profileCount: stats.profiles,
      userCount: stats.users,
    };
  });
};

export interface AccountDetails extends AccountSummary {
  rows: {
    profile: string;
    user: string;
    userLimit: string | undefined;
  }[];
}

// Data for show-account: the account summary plus one row per
// profile row of the account, in store order. Throws 'invalid' for a
// bad id shape and 'not-found' for an unknown account.
export const getAccount = (
  ctx: ServerContext,
  accountId: string,
): AccountDetails => {
  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  const row = accountRow(ctx, accountId);
  if (row === null) {
    throw new NxdError('not-found', `unknown account: ${accountId}`);
  }

  const limits = storeLimits(ctx);
  const profiles = storeProfiles(ctx);
  const stats = accountRowStats(profiles, accountId);

  return {
    account: accountId,
    contact: row.contact,
    limit: limitValue(limits, `@${accountId}`),
    maxProfiles: row.maxProfiles,
    maxUsers: row.maxUsers,
    profileCount: stats.profiles,
    rows: profiles
      .filter((p) => p.acct === accountId)
      .map((p) => ({
        profile: p.profile,
        user: p.user,
        userLimit: limitValue(limits, userKey(p.acct, p.user)),
      })),
    userCount: stats.users,
  };
};
