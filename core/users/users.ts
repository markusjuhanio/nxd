// core/users/users.ts — the store's users/profiles readers; the
// store is the only data source. a user is always the (acct, user)
// pair — the bare name can exist under several accounts.
import type { ServerContext } from '../runtime/context.ts';

import { readLimitMap, readLimitValue } from '../dnsdist/limits.ts';
import { buildDohUrl } from '../pure/doh.ts';
import { userKey } from '../pure/format.ts';
import { isValidAccountId } from '../pure/validate.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { readStore } from '../store/db.ts';
import { getAccountRow } from '../store/tables/accounts.ts';
import {
  getProfileRow,
  getUserRow,
  listProfileRows,
  listUserRows,
  type ProfileRow,
} from '../store/tables/users.ts';

// ---------- store readers ----------
// the users/profiles read side queries the store's profiles and users
// tables. a missing store reads as an empty set; seq order keeps the
// row order.

// readProfiles returns all profile rows in seq order, one user's
// rows when the pair is given, or one account's when only account is.
export const readProfiles = (
  ctx: ServerContext,
  account?: string,
  user?: string,
): ProfileRow[] => {
  return (
    readStore(ctx.dataDb, (database) =>
      listProfileRows(database, account, user),
    ) ?? []
  );
};

// readProfileRow returns null when the store or the row is missing.
export const readProfileRow = (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): ProfileRow | null => {
  return (
    readStore(ctx.dataDb, (database) =>
      getProfileRow(database, account, user, profile),
    ) ?? null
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
// the writers validate non-empty, so a canonical store never carries
// an empty one.
export const profileRefsOf = (rows: readonly ProfileRow[]): ProfileRef[] => {
  return rows
    .filter(
      (profileRow) =>
        profileRow.acct !== '' &&
        profileRow.user !== '' &&
        profileRow.profile !== '',
    )
    .map((profileRow): ProfileRef => ({
      acct: profileRow.acct,
      profile: profileRow.profile,
      user: profileRow.user,
    }));
};

// profileRefsOf over ctx.dataDb.
export const readProfileRefs = (ctx: ServerContext): ProfileRef[] => {
  return profileRefsOf(readProfiles(ctx));
};

// readAccountUserNames returns the account's user names sorted by user name;
// a user="" row drops out — such rows only appear in imported stores.
export const readAccountUserNames = (
  ctx: ServerContext,
  account: string,
): string[] => {
  return (readStore(ctx.dataDb, listUserRows) ?? [])
    .filter((userRow) => userRow.acct === account && userRow.user !== '')
    .map((userRow) => userRow.user);
};

// requireUser checks the pair exists in the store's users table:
// a missing pair throws 'not-found'. argument shapes are not validated
// here — a bad shape simply misses the lookup and reads as not-found;
// commands that want 'invalid' check the shapes themselves.
export const requireUser = (
  ctx: ServerContext,
  account: string,
  user: string,
): { acct: string; user: string } => {
  const exists =
    readStore(
      ctx.dataDb,
      (database) => getUserRow(database, account, user) !== null,
    ) ?? false;
  if (!exists) {
    throw new NxdError(
      'not-found',
      `user not found: ${userKey(account, user)}`,
    );
  }
  return { acct: account, user };
};

// ---------- typed read functions ----------
// the show-* commands' data as plain objects: no io, no exit codes;
// failures are NxdError/ExecError. the data comes from the store's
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
  const limits = readLimitMap(ctx);
  return readProfiles(ctx).map((profileRow) => ({
    account: profileRow.acct,
    accountLimit: readLimitValue(limits, `@${profileRow.acct}`),
    profile: profileRow.profile,
    user: profileRow.user,
    userLimit: readLimitValue(
      limits,
      userKey(profileRow.acct, profileRow.user),
    ),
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
  account: string,
  user: string,
): UserDetails => {
  requireUser(ctx, account, user);

  const rows = readProfiles(ctx, account, user);
  const limits = readLimitMap(ctx);

  const profiles: UserDetails['profiles'] = [];
  for (const profileRow of rows) {
    profiles.push({ profile: profileRow.profile });
  }

  return {
    account,
    accountLimit: readLimitValue(limits, `@${account}`),
    profiles,
    user,
    userLimit: readLimitValue(limits, userKey(account, user)),
  };
};

// listAccountUsers is the account's users list: one UserDetails per
// user with all profiles nested, in first-seen store order. throws
// 'invalid' for a bad id shape and 'not-found' for an unknown account.
export const listAccountUsers = (
  ctx: ServerContext,
  account: string,
): UserDetails[] => {
  if (!isValidAccountId(account)) {
    throw new NxdError('invalid', `invalid account ID: ${account}`);
  }
  const accountRow =
    readStore(ctx.dataDb, (database) => getAccountRow(database, account)) ??
    null;
  if (accountRow === null) {
    throw new NxdError('not-found', `unknown account: ${account}`);
  }

  const limits = readLimitMap(ctx);
  const profilesByUser = new Map<string, string[]>();
  for (const profileRow of readProfiles(ctx, account)) {
    const profiles = profilesByUser.get(profileRow.user) ?? [];
    profiles.push(profileRow.profile);
    profilesByUser.set(profileRow.user, profiles);
  }

  return [...profilesByUser.entries()].map(([user, profiles]) => ({
    account,
    accountLimit: readLimitValue(limits, `@${account}`),
    profiles: profiles.map((profile) => ({ profile })),
    user,
    userLimit: readLimitValue(limits, userKey(account, user)),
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
  account: string,
  user: string,
  profile: string,
): ProfileInstall => {
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  const row = readProfileRow(ctx, account, user, profile);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${userKey(account, user)}/${profile}`,
    );
  }

  return {
    account: row.acct,
    dlPath: row.dl,
    dohUrl: buildDohUrl(row.sni),
    domain,
    dotName: row.sni,
    profile,
    user,
  };
};
