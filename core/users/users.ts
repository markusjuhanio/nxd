// core/users/users.ts — the store's users/profiles readers and
// user-name resolution. The read side queries the store
// (storeProfiles & co below); the store is the only data source.
import type { ServerContext } from '../runtime/context.ts';

import { limitValue, storeLimits } from '../dnsdist/limits.ts';
import { dohUrl } from '../pure/doh.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { type ProfileRow, readStore } from '../store/db.ts';
import {
  getProfileRow,
  getUserRow,
  listProfileRows,
  listUserRows,
} from '../store/entities.ts';

export type ResolveUserResult =
  { message: string; ok: false } | { ok: true; user: string };

// accepts the full id or a
// unique "<acct>_<name>" suffix match; unknown names pass through unchanged
// so the caller reports "not found" itself. Rows only need {acct, user}:
// the store's users-table rows and profile rows both fit.
export const resolveUser = (
  rows: readonly { acct: string; user: string }[],
  arg: string,
): ResolveUserResult => {
  if (!/^[a-z0-9_]+$/.test(arg)) {
    return { message: `invalid name: ${arg}`, ok: false };
  }
  if (rows.some((r) => r.user === arg)) {
    return { ok: true, user: arg };
  }
  const matches = [
    ...new Set(
      rows.filter((r) => r.user === `${r.acct}_${arg}`).map((r) => r.user),
    ),
  ].sort();
  if (matches.length === 0) {
    return { ok: true, user: arg };
  }
  if (matches.length === 1) {
    return { ok: true, user: matches[0] };
  }
  return {
    message: `Several users named ${arg}: ${matches.join(' ')}. Use the full id.`,
    ok: false,
  };
};

// resolveUser over the store's users table — the writers' pre-transaction
// resolution (audit strings and early errors); each
// writeStore transaction re-resolves over its own rows before touching
// data, so this snapshot is never authoritative.
export const resolveStoreUser = (ctx: ServerContext, arg: string): string => {
  const r = resolveUser(readStore(ctx.dataDb, listUserRows) ?? [], arg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  return r.user;
};

// ---------- store readers ----------
// The users/profiles read side queries the store's profiles/users tables;
// a missing store degrades to an empty set, and seq order keeps the row
// order.

// listProfileRows over ctx.dataDb — all profile rows in seq (file)
// order, or one user's when user is given.
export const storeProfiles = (
  ctx: ServerContext,
  user?: string,
): ProfileRow[] => {
  return readStore(ctx.dataDb, (db) => listProfileRows(db, user)) ?? [];
};

// getProfileRow over ctx.dataDb — null when the store or the row is
// missing.
export const storeProfileRow = (
  ctx: ServerContext,
  usr: string,
  prof: string,
): ProfileRow | null => {
  return readStore(ctx.dataDb, (db) => getProfileRow(db, usr, prof)) ?? null;
};

// userProfilePairs over store rows — (user, profile) pairs in seq
// order with BOTH fields non-empty (the writers validate non-empty,
// canonical stores never carry an empty one).
export const profilePairsOf = (
  rows: readonly ProfileRow[],
): [string, string][] => {
  return rows
    .filter((p) => p.user !== '' && p.profile !== '')
    .map((p): [string, string] => [p.user, p.profile]);
};

// profilePairsOf over ctx.dataDb.
export const storeProfilePairs = (ctx: ServerContext): [string, string][] => {
  return profilePairsOf(storeProfiles(ctx));
};

// accountUsers over the users table — the account's users in id order
// (ORDER BY user is byte order); a user="" row drops out (import-only).
export const storeAccountUsers = (
  ctx: ServerContext,
  acct: string,
): string[] => {
  return (readStore(ctx.dataDb, listUserRows) ?? [])
    .filter((r) => r.acct === acct && r.user !== '')
    .map((r) => r.user);
};

// resolveStoreUser + the users-table existence check its callers pair
// it with: an invalid or ambiguous name throws 'invalid', a resolved
// name with no users row throws 'not-found'. Returns the resolved user
// id.
export const requireStoreUser = (ctx: ServerContext, arg: string): string => {
  const usr = resolveStoreUser(ctx, arg);
  const exists =
    readStore(ctx.dataDb, (db) => getUserRow(db, usr) !== null) ?? false;
  if (!exists) {
    throw new NxdError('not-found', `user not found: ${usr}`);
  }
  return usr;
};

// ---------- typed read functions ----------
// The show-* commands' data as plain objects: no io, no exit codes;
// failures are NxdError/ExecError. The data comes from the store's
// profiles table + limits table.

export interface ListedRow {
  account: string;
  accountLimit: string | undefined;
  profile: string;
  user: string;
  userLimit: string | undefined;
}

// show-users's data: every profile row with the @account shared
// limit and the per-user limit resolved from the limits table, in seq
// (file) order.
export const listUsers = (ctx: ServerContext): ListedRow[] => {
  const limits = storeLimits(ctx);
  return storeProfiles(ctx).map((p) => ({
    account: p.acct,
    accountLimit: limitValue(limits, `@${p.acct}`),
    profile: p.profile,
    user: p.user,
    userLimit: limitValue(limits, p.user),
  }));
};

export interface UserDetails {
  account: string;
  accountLimit: string | undefined;
  profiles: {
    profile: string;
  }[];
  user: string;
  userLimit: string | undefined;
}

// show-user's data: the resolved user's account (first acct= across
// its profile rows), the two limits and one row per profile.
export const getUser = (ctx: ServerContext, arg: string): UserDetails => {
  const usr = requireStoreUser(ctx, arg);
  const rows = storeProfiles(ctx, usr);
  const limits = storeLimits(ctx);
  const profiles: UserDetails['profiles'] = [];
  for (const p of rows) {
    profiles.push({ profile: p.profile });
  }
  // first acct= across the rows
  const account = rows[0]?.acct ?? '';
  return {
    account,
    accountLimit: limitValue(limits, `@${account}`),
    profiles,
    user: usr,
    userLimit: limitValue(limits, usr),
  };
};

export interface ProfileInstall {
  account: string;
  dlPath: string; // dl= field — the mobileconfig download path element
  dohUrl: string; // https://<sni>/dns-query — sni= is the credential
  domain: string; // DOMAIN from config.env
  dotName: string; // sni= field
  profile: string;
  user: string;
}

// show-profile's data: the resolved <user>/<profile> row's fields
// plus the domain. 'profile not found' also covers an unknown user.
export const getProfile = (
  ctx: ServerContext,
  userArg: string,
  profArg: string,
): ProfileInstall => {
  // DOMAIN from config.env
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usr = resolveStoreUser(ctx, userArg);
  // the user+profile row
  const row = storeProfileRow(ctx, usr, profArg);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${profArg}`);
  }
  return {
    account: row.acct,
    dlPath: row.dl,
    dohUrl: dohUrl(row.sni),
    domain,
    dotName: row.sni,
    profile: profArg,
    user: usr,
  };
};
