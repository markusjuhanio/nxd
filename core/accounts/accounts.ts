// core/accounts/accounts.ts — account reads from the SQLite store
// (roadmap 2 b2-2): the accounts table is authoritative, accounts.lua
// is gone. User/profile counts and the per-account rows come from the
// profiles table and the shared limit from the limits table since
// roadmap 2 b3-2 — the last users.lua/limits.lua readers are gone.
import type { ServerContext } from '../runtime/context.ts';
import type { AccountRow, ProfileRow } from '../store/import.ts';

import { limitValue, storeLimits } from '../dnsdist/limits.ts';
import { NxdError } from '../runtime/errors.ts';
import { getAccountRow, listAccountRows, readStore } from '../store/db.ts';
import { storeProfiles } from '../users/users.ts';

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

// show-account.sh:16-17 / show-accounts.sh:16-17 over store profile
// rows — the accountRowStats semantics: profiles = the rows whose acct
// is the account (a user="" row still counts as a profile), users =
// distinct non-empty user ids (the old luaFields [^"]+ grep parity).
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

// show-accounts.sh's data: one summary per store row in seq (file)
// order — quota/contact fields verbatim, counts via accountRowStats.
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
    ecs: string;
    profile: string;
    user: string;
    userLimit: string | undefined;
  }[];
}

// show-account.sh's data: the account summary plus one row per
// acct="…" profile row (store seq order). [a-z0-9]+ rejects other id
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
  const limits = storeLimits(ctx);
  const profiles = storeProfiles(ctx);
  const stats = accountRowStats(profiles, acct);
  return {
    account: acct,
    contact: row.contact,
    limit: limitValue(limits, `@${acct}`),
    maxProfiles: row.maxProfiles,
    maxUsers: row.maxUsers,
    profileCount: stats.profiles,
    rows: profiles
      .filter((p) => p.acct === acct)
      .map((p) => ({
        ecs: p.ecs,
        profile: p.profile,
        user: p.user,
        userLimit: limitValue(limits, p.user),
      })),
    userCount: stats.users,
  };
};
