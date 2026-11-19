// core/accounts/accounts.ts — account reads from the SQLite store
// (roadmap 2 b2-2): the accounts table is authoritative, accounts.lua
// is gone. User/profile counts still come from users.lua
// (accountRowStats) and the shared limit from limits.lua
// (parseLimitsLua) until those readers move in b2-3/b3.
import type { ServerContext } from '../runtime/context.ts';
import type { AccountRow } from '../store/import.ts';

import { limitValue, parseLimitsLua } from '../dnsdist/limits.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { getAccountRow, listAccountRows, readStore } from '../store/db.ts';
import { accountRowStats, acctLines, luaField } from '../users/users.ts';

// ctx-level readers so callers do not each wire readStore: a missing
// store degrades to an empty set like a missing accounts.lua did.
export const accountRows = (ctx: ServerContext): AccountRow[] => {
  return readStore(ctx.dataDb, listAccountRows) ?? [];
};

export const accountRow = (
  ctx: ServerContext,
  id: string,
): AccountRow | null => {
  return readStore(ctx.dataDb, (db) => getAccountRow(db, id)) ?? null;
};

// ---------- typed read functions (core/commands split, step 1) ----------

export interface AccountSummary {
  account: string;
  contact: string;
  limit: string | undefined; // the @account shared limit
  maxProfiles: string;
  maxUsers: string;
  profileCount: number;
  userCount: number;
}

// show-accounts.sh's data: one summary per store row in seq (file) order
// — quota/contact fields verbatim, counts via accountRowStats.
export const listAccounts = (ctx: ServerContext): AccountSummary[] => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  return accountRows(ctx).map((r) => {
    const stats = accountRowStats(usersText, r.id);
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
    ecs: string;
    profile: string;
    user: string;
    userLimit: string | undefined;
  }[];
}

// show-account.sh's data: the account summary plus one row per acctLines
// match (luaField per field, file order). [a-z0-9]+ rejects other id
// shapes; an absent id throws 'not-found'.
export const getAccount = (
  ctx: ServerContext,
  acct: string,
): AccountDetails => {
  // show-account.sh:8 — [[ "$ACCT" =~ ^[a-z0-9]+$ ]]
  if (!/^[a-z0-9]+$/.test(acct)) {
    throw new NxdError('invalid', 'account must be a-z0-9');
  }
  const row = accountRow(ctx, acct);
  if (row === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const stats = accountRowStats(usersText, acct);
  return {
    account: acct,
    contact: row.contact,
    limit: limitValue(limits, `@${acct}`),
    maxProfiles: row.maxProfiles,
    maxUsers: row.maxUsers,
    profileCount: stats.profiles,
    rows: acctLines(usersText, acct).map((l) => {
      const user = luaField(l, 'user');
      return {
        ecs: luaField(l, 'ecs'),
        profile: luaField(l, 'profile'),
        user,
        userLimit: limitValue(limits, user),
      };
    }),
    userCount: stats.users,
  };
};
