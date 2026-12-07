// core/users/users.ts — the store's users/profiles readers. The read
// side queries the store, the only data source. A user is always the
// (acct, user) pair — the bare name can exist under several accounts.
import type { ServerContext } from '../runtime/context.ts';

import { limitValue, storeLimits } from '../dnsdist/limits.ts';
import { buildDohUrl } from '../pure/doh.ts';
import { userKey } from '../pure/format.ts';
import { isValidAccountId } from '../pure/validate.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { type ProfileRow, readStore } from '../store/db.ts';
import {
  getAccountRow,
  getProfileRow,
  getUserRow,
  listProfileRows,
  listUserRows,
} from '../store/entities.ts';

// ---------- store readers ----------
// The users/profiles read side queries the store's profiles and users
// tables. A missing store reads as an empty set; seq order keeps the
// row order.

// storeProfiles returns all profile rows in seq order, one user's
// rows when the pair is given, or one account's when only acct is.
export const storeProfiles = (
  ctx: ServerContext,
  acct?: string,
  user?: string,
): ProfileRow[] => {
  return readStore(ctx.dataDb, (db) => listProfileRows(db, acct, user)) ?? [];
};

// storeProfileRow returns null when the store or the row is missing.
export const storeProfileRow = (
  ctx: ServerContext,
  acct: string,
  user: string,
  profile: string,
): ProfileRow | null => {
  return (
    readStore(ctx.dataDb, (db) => getProfileRow(db, acct, user, profile)) ??
    null
  );
};

// ProfileRef is the (acct, user, profile) triple the writers iterate.
export interface ProfileRef {
  acct: string;
  profile: string;
  user: string;
}

// profileRefsOf returns the (acct, user, profile) triples of the given
// rows in seq order, keeping only rows where all fields are non-empty.
// The writers validate non-empty, so a canonical store never carries
// an empty one.
export const profileRefsOf = (rows: readonly ProfileRow[]): ProfileRef[] => {
  return rows
    .filter((p) => p.acct !== '' && p.user !== '' && p.profile !== '')
    .map((p): ProfileRef => ({
      acct: p.acct,
      profile: p.profile,
      user: p.user,
    }));
};

// profileRefsOf over ctx.dataDb.
export const storeProfileRefs = (ctx: ServerContext): ProfileRef[] => {
  return profileRefsOf(storeProfiles(ctx));
};

// storeAccountUsers returns the account's user names in id order;
// a user="" row drops out — such rows only appear in imported stores.
export const storeAccountUsers = (
  ctx: ServerContext,
  acct: string,
): string[] => {
  return (readStore(ctx.dataDb, listUserRows) ?? [])
    .filter((r) => r.acct === acct && r.user !== '')
    .map((r) => r.user);
};

// requireStoreUser checks the pair exists in the store's users table:
// a missing pair throws 'not-found'. Argument shapes are not validated
// here — a bad shape simply misses the lookup and reads as not-found;
// commands that want 'invalid' check the shapes themselves.
export const requireStoreUser = (
  ctx: ServerContext,
  acct: string,
  user: string,
): { acct: string; user: string } => {
  const exists =
    readStore(ctx.dataDb, (db) => getUserRow(db, acct, user) !== null) ?? false;
  if (!exists) {
    throw new NxdError('not-found', `user not found: ${userKey(acct, user)}`);
  }
  return { acct, user };
};

// ---------- typed read functions ----------
// The show-* commands' data as plain objects: no io, no exit codes;
// failures are NxdError/ExecError. The data comes from the store's
// profiles table and limits table.

export interface ListedRow {
  account: string;
  accountLimit: string | undefined;
  profile: string;
  user: string;
  userLimit: string | undefined;
}

// listUsers is show-users's data: every profile row with the @account
// shared limit and the per-user limit resolved from the limits table,
// in seq order.
export const listUsers = (ctx: ServerContext): ListedRow[] => {
  const limits = storeLimits(ctx);
  return storeProfiles(ctx).map((p) => ({
    account: p.acct,
    accountLimit: limitValue(limits, `@${p.acct}`),
    profile: p.profile,
    user: p.user,
    userLimit: limitValue(limits, userKey(p.acct, p.user)),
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

// getUser is show-user's data: the pair's account, the two limits and
// one row per profile.
export const getUser = (
  ctx: ServerContext,
  acct: string,
  user: string,
): UserDetails => {
  requireStoreUser(ctx, acct, user);

  const rows = storeProfiles(ctx, acct, user);
  const limits = storeLimits(ctx);

  const profiles: UserDetails['profiles'] = [];
  for (const p of rows) {
    profiles.push({ profile: p.profile });
  }

  return {
    account: acct,
    accountLimit: limitValue(limits, `@${acct}`),
    profiles,
    user,
    userLimit: limitValue(limits, userKey(acct, user)),
  };
};

// listAccountUsers is the account's users list: one UserDetails per
// user with all profiles nested, in first-seen store order. Throws
// 'invalid' for a bad id shape and 'not-found' for an unknown account.
export const listAccountUsers = (
  ctx: ServerContext,
  acct: string,
): UserDetails[] => {
  if (!isValidAccountId(acct)) {
    throw new NxdError('invalid', `invalid account ID: ${acct}`);
  }
  const account =
    readStore(ctx.dataDb, (db) => getAccountRow(db, acct)) ?? null;
  if (account === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }

  const limits = storeLimits(ctx);
  const profilesByUser = new Map<string, string[]>();
  for (const p of storeProfiles(ctx, acct)) {
    const profiles = profilesByUser.get(p.user) ?? [];
    profiles.push(p.profile);
    profilesByUser.set(p.user, profiles);
  }

  return [...profilesByUser.entries()].map(([user, profiles]) => ({
    account: acct,
    accountLimit: limitValue(limits, `@${acct}`),
    profiles: profiles.map((profile) => ({ profile })),
    user,
    userLimit: limitValue(limits, userKey(acct, user)),
  }));
};

export interface ProfileInstall {
  account: string;
  dlPath: string; // the dl= field — the mobileconfig download path element
  dohUrl: string; // https://<sni>/dns-query — the sni= field is the credential
  domain: string; // DOMAIN from config.env
  dotName: string; // the sni= field
  profile: string;
  user: string;
}

// getProfile is show-profile's data: the (acct, user, profile) row's
// fields plus the domain. 'profile not found' also covers an unknown
// user.
export const getProfile = (
  ctx: ServerContext,
  acct: string,
  user: string,
  profArg: string,
): ProfileInstall => {
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  const row = storeProfileRow(ctx, acct, user, profArg);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${userKey(acct, user)}/${profArg}`,
    );
  }

  return {
    account: row.acct,
    dlPath: row.dl,
    dohUrl: buildDohUrl(row.sni),
    domain,
    dotName: row.sni,
    profile: profArg,
    user,
  };
};
