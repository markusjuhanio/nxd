// core/accounts/accounts.ts — account reads from the SQLite store:
// user/profile counts and rows from the profiles table, the shared
// limit from the limits table.
import type { ServerContext } from '../runtime/context.ts';
import type { AccountRow } from '../store/tables/accounts.ts';
import type { ProfileRow } from '../store/tables/users.ts';

import { readLimitMap, readLimitValue } from '../dnsdist/limits.ts';
import { userKey } from '../pure/format.ts';
import { isValidAccountId } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { getAccountRow, listAccountRows } from '../store/tables/accounts.ts';
import { readProfiles } from '../users/users.ts';

// ctx-level readers so callers do not each wire readStore: a missing
// store degrades to an empty set.
export const readAccountRows = (ctx: ServerContext): AccountRow[] => {
  return readStore(ctx.dataDb, listAccountRows) ?? [];
};

export const readAccountRow = (
  ctx: ServerContext,
  id: string,
): AccountRow | null => {
  return (
    readStore(ctx.dataDb, (database) => getAccountRow(database, id)) ?? null
  );
};

// ---------- typed read functions ----------

export interface AccountSummary {
  account: string;
  contact: string;
  limit: string | undefined; // the @account shared limit
  maxProfiles: string;
  maxUsers: string;
  partner: string | null; // partners.id, null = a direct account
  profileCount: number;
  userCount: number;
}

// counts one account's profile rows: every row counts as a profile
// (even a row without a user), users counts the distinct user names.
export const countProfilesAndUsers = (
  rows: readonly ProfileRow[],
  account: string,
): { profiles: number; users: number } => {
  const users = new Set<string>();
  let profiles = 0;
  for (const profileRow of rows) {
    if (profileRow.acct !== account) {
      continue;
    }
    profiles += 1;
    if (profileRow.user !== '') {
      users.add(profileRow.user);
    }
  }
  return { profiles, users: users.size };
};

// data for show-accounts: one summary per account row, in store order.
// quota and contact fields pass through unchanged.
export const listAccounts = (ctx: ServerContext): AccountSummary[] => {
  const limits = readLimitMap(ctx);
  const profiles = readProfiles(ctx);

  return readAccountRows(ctx).map((accountRow) => {
    const stats = countProfilesAndUsers(profiles, accountRow.id);

    return {
      account: accountRow.id,
      contact: accountRow.contact,
      limit: readLimitValue(limits, `@${accountRow.id}`),
      maxProfiles: accountRow.maxProfiles,
      maxUsers: accountRow.maxUsers,
      partner: accountRow.partnerId,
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

// data for show-account: the account summary plus one row per
// profile row of the account, in store order. throws 'invalid' for a
// bad id shape and 'not-found' for an unknown account.
export const getAccount = (
  ctx: ServerContext,
  accountId: string,
): AccountDetails => {
  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  const row = readAccountRow(ctx, accountId);
  if (row === null) {
    throw new NxdError('not-found', `unknown account: ${accountId}`);
  }

  const limits = readLimitMap(ctx);
  const profiles = readProfiles(ctx);
  const stats = countProfilesAndUsers(profiles, accountId);

  return {
    account: accountId,
    contact: row.contact,
    limit: readLimitValue(limits, `@${accountId}`),
    maxProfiles: row.maxProfiles,
    maxUsers: row.maxUsers,
    partner: row.partnerId,
    profileCount: stats.profiles,
    rows: profiles
      .filter((profileRow) => profileRow.acct === accountId)
      .map((profileRow) => ({
        profile: profileRow.profile,
        user: profileRow.user,
        userLimit: readLimitValue(
          limits,
          userKey(profileRow.acct, profileRow.user),
        ),
      })),
    userCount: stats.users,
  };
};
