// core/users/users.ts — users.lua parsing, the store's users/profiles
// readers and user-name resolution. Ports the grep -oP 'key="\K[^"]+'
// field extraction used by every script and resolve-user.inc:5-19
// (resolve_user). Rows are the lines containing "user="; fields are the
// first key="value" match per line — duplicate keys in a hand-edited row
// collapse to the first value (bash would print all). Since roadmap 2
// b3-1 the read side queries the store (storeProfiles & co below); the
// generated users.lua stays the dnsdist input only.
import type { Profile } from '../pure/model.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { ProfileRow } from '../store/import.ts';

import { limitValue, storeLimits } from '../dnsdist/limits.ts';
import { clientGroups } from '../pihole/db.ts';
import { cmpStr } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  getProfileRow,
  getUserRow,
  listProfileRows,
  listUserRows,
  readStore,
} from '../store/db.ts';

// The get() helper of the bash scripts: first key="value" on one line.
export const luaField = (line: string, key: string): string => {
  const m = new RegExp(`${key}="([^"]*)"`).exec(line);
  return m?.[1] ?? '';
};

// grep -oP 'key="\K[^"]+' on one line: every value in order ([^"]+ —
// an empty value yields nothing). The shared collect for the spots that
// pulled all matches out of a row (workarounds report #13, 3rd bullet).
export const luaFields = (line: string, key: string): string[] => {
  return [...line.matchAll(new RegExp(`${key}="([^"]+)"`, 'g'))].map(
    (m) => m[1],
  );
};

// users.lua rows in file order (cbe1e2b:dns/scripts/lib/resolve-user.inc:9
// greps 'user=' lines; add-profile.sh:61 writes one row per line).
export const parseUsersLua = (text: string): Profile[] => {
  const rows: Profile[] = [];
  for (const line of text.split('\n')) {
    if (!line.includes('user=')) {
      continue;
    }
    rows.push({
      acct: luaField(line, 'acct'),
      dl: luaField(line, 'dl'),
      ecs: luaField(line, 'ecs'),
      path: luaField(line, 'path'),
      profile: luaField(line, 'profile'),
      sni: luaField(line, 'sni'),
      statsOff: line.includes('stats=false'), // usage.sh:21
      user: luaField(line, 'user'),
    });
  }
  return rows;
};

// The `grep "acct=\"$ID\""` row set shared by show-account.sh:15 and
// show-accounts.sh:15 — raw lines containing the substring, in file order.
export const acctLines = (text: string, acct: string): string[] => {
  return text.split('\n').filter((l) => l.includes(`acct="${acct}"`));
};

// show-account.sh:16-17 / show-accounts.sh:16-17 — nu = unique user ids
// (grep -oP 'user="\K[^"]+' | sort -u | grep -c .), np = non-empty matching
// lines (grep -c .).
export const accountRowStats = (
  text: string,
  acct: string,
): { profiles: number; users: number } => {
  const lines = acctLines(text, acct);
  const users = new Set(lines.flatMap((l) => luaFields(l, 'user')));
  return { profiles: lines.filter((l) => l !== '').length, users: users.size };
};

// del-account.sh:11-16 — users of the account: every user="…" match on
// acct="ACCT" lines, sort -u. The "still has users" message joins them
// with a trailing space (tr '\n' ' ') at each call site.
export const accountUsers = (text: string, acct: string): string[] => {
  return [
    ...new Set(acctLines(text, acct).flatMap((l) => luaFields(l, 'user'))),
  ].sort(cmpStr);
};

export type ResolveUserResult =
  { message: string; ok: false } | { ok: true; user: string };

// cbe1e2b:dns/scripts/lib/resolve-user.inc:5-19 — accepts the full id or a
// unique "<acct>_<name>" suffix match; unknown names pass through unchanged
// so the caller reports "not found" itself. Rows only need {acct, user}:
// parsed users.lua Profiles and the store's users-table rows both fit.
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

// resolveUser + the `grep 'user="USR"'` existence check its callers pair
// it with (show-user.sh:9-10, set-stats.sh, own_args — workarounds report
// #13, 2nd bullet): an invalid or ambiguous name throws 'invalid', a
// resolved name with no user="…" line throws 'not-found'. Returns the
// resolved user id.
export const requireUser = (text: string, arg: string): string => {
  const r = resolveUser(parseUsersLua(text), arg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  if (!text.split('\n').some((l) => l.includes(`user="${r.user}"`))) {
    throw new NxdError('not-found', `user not found: ${r.user}`);
  }
  return r.user;
};

// resolveUser over the store's users table — the writers' pre-transaction
// resolution (audit strings and early errors, roadmap 2 b2-3); each
// writeStore transaction re-resolves over its own rows before touching
// data, so this snapshot is never authoritative.
export const resolveStoreUser = (ctx: ServerContext, arg: string): string => {
  const r = resolveUser(readStore(ctx.dataDb, listUserRows) ?? [], arg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  return r.user;
};

// ---------- store readers (roadmap 2 b3-1) ----------
// The users/profiles read side queries the store's profiles/users tables
// instead of parsing the generated users.lua; a missing store degrades
// to an empty set like a missing file did, and seq order keeps the old
// file order.

// listProfileRows over ctx.dataDb — all profile rows in seq (file)
// order, or one user's when user is given.
export const storeProfiles = (
  ctx: ServerContext,
  user?: string,
): ProfileRow[] => {
  return readStore(ctx.dataDb, (db) => listProfileRows(db, user)) ?? [];
};

// getProfileRow over ctx.dataDb — null when the store or the row is
// missing (the old firstProfileRowLine miss).
export const storeProfileRow = (
  ctx: ServerContext,
  usr: string,
  prof: string,
): ProfileRow | null => {
  return readStore(ctx.dataDb, (db) => getProfileRow(db, usr, prof)) ?? null;
};

// userProfilePairs over store rows — (user, profile) pairs in seq
// order with BOTH fields non-empty: the old grep's [^"]+ dropped a row
// whose user=/profile= was "", reachable only through a hand-edited
// data-import file (the writers validate non-empty, canonical stores
// never carry it).
export const profilePairsOf = (
  rows: readonly ProfileRow[],
): [string, string][] => {
  return rows
    .filter((p) => p.user !== '' && p.profile !== '')
    .map((p): [string, string] => [p.user, p.profile]);
};

// profilePairsOf over ctx.dataDb — the store form of the deleted
// userProfilePairs text helper.
export const storeProfilePairs = (ctx: ServerContext): [string, string][] => {
  return profilePairsOf(storeProfiles(ctx));
};

// accountUsers over the users table — the account's users in id order
// (ORDER BY user is byte order, the cmpStr sort accountUsers ran); a
// user="" row drops like the old luaFields [^"]+ did (import-only).
export const storeAccountUsers = (
  ctx: ServerContext,
  acct: string,
): string[] => {
  return (readStore(ctx.dataDb, listUserRows) ?? [])
    .filter((r) => r.acct === acct && r.user !== '')
    .map((r) => r.user);
};

// requireUser over the store — resolveStoreUser + the users-table
// existence check its callers pair it with: an invalid or ambiguous
// name throws 'invalid', a resolved name with no users row throws
// 'not-found'. Returns the resolved user id.
export const requireStoreUser = (ctx: ServerContext, arg: string): string => {
  const usr = resolveStoreUser(ctx, arg);
  const exists =
    readStore(ctx.dataDb, (db) => getUserRow(db, usr) !== null) ?? false;
  if (!exists) {
    throw new NxdError('not-found', `user not found: ${usr}`);
  }
  return usr;
};

// check-extra.inc:1 / check-details.sh:3 / live.sh:6 — grep -oE
// '/dns-[0-9a-f]+' over users.lua: every DoH path token (with its leading
// slash) in file order, duplicates kept (grep prints every match).
export const dohTokens = (text: string): string[] => {
  return [...text.matchAll(/\/dns-[0-9a-f]+/g)].map((m) => m[0]);
};

// check-doh-path.sh:3 — grep -oP 'path="/\Kdns-[0-9a-f]+' | head -n1:
// the FIRST profile's DoH path without the leading slash (the shared
// path every profile serves, used by the DoH self-check).
export const firstDohPath = (text: string): string | null => {
  const m = /path="\/(dns-[0-9a-f]+)/.exec(text);
  return m?.[1] ?? null;
};

// ---------- typed read functions (core/commands split, step 1) ----------
// The show-* commands' data as plain objects: no io, no exit codes;
// failures are NxdError/ExecError (docs/plans/decisions/2026-11-17-core-commands.md).
// Since roadmap 2 b3-1 the data comes from the store's profiles table +
// limits table (the generated users.lua/limits.lua are dnsdist inputs).

export interface ListedRow {
  account: string;
  accountLimit: string | undefined;
  ecs: string;
  profile: string;
  user: string;
  userLimit: string | undefined;
}

// show-users.sh's data: every profile row with the @account shared
// limit and the per-user limit resolved from the limits table, in seq
// (file) order.
export const listUsers = (ctx: ServerContext): ListedRow[] => {
  const limits = storeLimits(ctx);
  return storeProfiles(ctx).map((p) => ({
    account: p.acct,
    accountLimit: limitValue(limits, `@${p.acct}`),
    ecs: p.ecs,
    profile: p.profile,
    user: p.user,
    userLimit: limitValue(limits, p.user),
  }));
};

export interface UserDetails {
  account: string;
  accountLimit: string | undefined;
  profiles: {
    ecs: string;
    group: string;
    profile: string;
  }[];
  user: string;
  userLimit: string | undefined;
}

// show-user.sh's data: the resolved user's account (first acct= across
// its profile rows), the two limits and one row per profile with the
// Pi-hole group of the row's ECS ip ('Default' when the db returns '').
// Strict: a failed group query throws (who-ecs got the same at step 0).
export const getUser = async (
  ctx: ServerContext,
  arg: string,
): Promise<UserDetails> => {
  const usr = requireStoreUser(ctx, arg);
  const rows = storeProfiles(ctx, usr);
  const limits = storeLimits(ctx);
  const profiles: UserDetails['profiles'] = [];
  for (const p of rows) {
    const ecs = p.ecs;
    // show-user.sh:18 — ${ECS%/32}: strip one trailing /32
    const ip = ecs.endsWith('/32') ? ecs.slice(0, -3) : ecs;
    const grp = await clientGroups(ctx, ip, { strict: true });
    profiles.push({
      ecs,
      group: grp === '' ? 'Default' : grp,
      profile: p.profile,
    });
  }
  // show-user.sh:12 — first acct= across the rows (head -n1)
  const account = rows[0]?.acct ?? '';
  return {
    account,
    accountLimit: limitValue(limits, `@${account}`),
    profiles,
    user: usr,
    userLimit: limitValue(limits, usr),
  };
};
