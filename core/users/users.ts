// core/users/users.ts — users.lua parsing and user-name resolution.
// Ports the grep -oP 'key="\K[^"]+' field extraction used by every script
// and resolve-user.inc:5-19 (resolve_user). Rows are the lines containing
// "user="; fields are the first key="value" match per line — duplicate keys
// in a hand-edited row collapse to the first value (bash would print all).
import type { Profile } from '../pure/model.ts';
import type { ServerContext } from '../runtime/context.ts';

import { limitValue, parseLimitsLua } from '../dnsdist/limits.ts';
import { clientGroups } from '../pihole/db.ts';
import { cmpStr } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';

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

// update-all-profiles.sh:4-5 — grep -oP 'user="\K[^"]+", profile="[^"]+'
// per line, pairs in file order: the user-side closing quote is required
// (it sits inside the literal `", profile="`), the profile-side one is NOT
// (the profile value runs to the next quote or end of line). NOT
// parseUsersLua, whose per-field parse would also accept non-adjacent
// field order the bash grep misses.
export const userProfilePairs = (text: string): [string, string][] => {
  const pairs: [string, string][] = [];
  for (const line of text.split('\n')) {
    for (const m of line.matchAll(/user="([^"]+)", profile="([^"]+)/g)) {
      pairs.push([m[1], m[2]]);
    }
  }
  return pairs;
};

export type ResolveUserResult =
  { message: string; ok: false } | { ok: true; user: string };

// cbe1e2b:dns/scripts/lib/resolve-user.inc:5-19 — accepts the full id or a
// unique "<acct>_<name>" suffix match; unknown names pass through unchanged
// so the caller reports "not found" itself.
export const resolveUser = (
  rows: readonly Profile[],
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

// ---------- S7 lifecycle row surgery ----------
// The `ROWRE="user=\"$USR\", profile=\"$PROF\""` adjacency the lifecycle
// scripts grep/sed on (del-profile.sh:14, rotate-*.sh, add-profile.sh:19).

export const profileRowNeedle = (usr: string, prof: string): string =>
  `user="${usr}", profile="${prof}"`;

// grep "$ROWRE" | head -n1 — the first line containing the needle.
export const firstProfileRowLine = (
  text: string,
  usr: string,
  prof: string,
): string | null => {
  const needle = profileRowNeedle(usr, prof);
  return text.split('\n').find((l) => l.includes(needle)) ?? null;
};

// sed -i "/$ROWRE/d" (del-profile.sh:22) — drop EVERY line containing
// the needle, nothing else touched.
export const deleteProfileRows = (
  text: string,
  usr: string,
  prof: string,
): string => {
  const needle = profileRowNeedle(usr, prof);
  return text
    .split('\n')
    .filter((l) => !l.includes(needle))
    .join('\n');
};

// sed "/$ROWRE/s#key=\"OLD\"#key=\"NEW\"#" (rotate-*.sh) — first
// occurrence per needle line (no /g), applied to every matching line;
// a needle line without the field is unchanged.
export const replaceProfileField = (
  text: string,
  usr: string,
  prof: string,
  key: string,
  oldValue: string,
  newValue: string,
): string => {
  const needle = profileRowNeedle(usr, prof);
  const from = `${key}="${oldValue}"`;
  const to = `${key}="${newValue}"`;
  return text
    .split('\n')
    .map((line) => {
      if (!line.includes(needle)) {
        return line;
      }
      const i = line.indexOf(from);
      return i < 0
        ? line
        : `${line.slice(0, i)}${to}${line.slice(i + from.length)}`;
    })
    .join('\n');
};

// add-profile.sh:61 — sed -i '$i' inserts the new row before the last
// record (the closing '}'); field order is the bash row verbatim.
// dohPath is stored WITHOUT its leading slash handled by the caller —
// the row always writes path="/<dohPath>".
export const insertProfileRow = (
  text: string,
  f: {
    acct: string;
    dl: string;
    dohPath: string;
    ecs: string;
    profile: string;
    sniHost: string;
    user: string;
  },
): string => {
  const row =
    `  { user="${f.user}", profile="${f.profile}", dl="${f.dl}", ` +
    `path="/${f.dohPath}", sni="${f.sniHost}", ecs="${f.ecs}", ` +
    `acct="${f.acct}" },`;
  if (text === '') {
    return text; // sed '$i' on a zero-byte file inserts nothing
  }
  const trailing = text.endsWith('\n');
  const body = trailing ? text.slice(0, -1) : text;
  const lines = body.split('\n');
  lines.splice(lines.length - 1, 0, row);
  return `${lines.join('\n')}${trailing ? '\n' : ''}`;
};

// set-stats.sh:13,15 — the two sed -i passes over user="…" lines: first
// strip every ', stats=false' (the s///g flag), then — only when turning
// stats off — replace the FIRST ' }' on each matching line with
// ', stats=false }' (sed s/// without /g is first-per-line).
export const setStatsFlag = (
  text: string,
  user: string,
  off: boolean,
): string => {
  const needle = `user="${user}"`;
  return text
    .split('\n')
    .map((line) => {
      if (!line.includes(needle)) {
        return line;
      }
      const stripped = line.replaceAll(', stats=false', '');
      return off ? stripped.replace(' }', ', stats=false }') : stripped;
    })
    .join('\n');
};

// ---------- typed read functions (core/commands split, step 1) ----------
// The show-* commands' data as plain objects: no io, no exit codes;
// failures are NxdError/ExecError (docs/plans/decisions/2026-11-17-core-commands.md).

export interface ListedRow {
  account: string;
  accountLimit: string | undefined;
  ecs: string;
  profile: string;
  user: string;
  userLimit: string | undefined;
}

// show-users.sh's data: every users.lua record with the @account shared
// limit and the per-user limit resolved from limits.lua, in file order.
export const listUsers = (ctx: ServerContext): ListedRow[] => {
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  return parseUsersLua(readIfExists(ctx.usersLua) ?? '').map((p) => ({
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
// its user="…" lines), the two limits and one row per profile with the
// Pi-hole group of the row's ECS ip ('Default' when the db returns '').
// Strict: a failed group query throws (who-ecs got the same at step 0).
export const getUser = async (
  ctx: ServerContext,
  arg: string,
): Promise<UserDetails> => {
  const text = readIfExists(ctx.usersLua) ?? '';
  const usr = requireUser(text, arg);
  const rows = text.split('\n').filter((l) => l.includes(`user="${usr}"`));
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const profiles: UserDetails['profiles'] = [];
  for (const row of rows) {
    const ecs = luaField(row, 'ecs');
    // show-user.sh:18 — ${ECS%/32}: strip one trailing /32
    const ip = ecs.endsWith('/32') ? ecs.slice(0, -3) : ecs;
    const grp = await clientGroups(ctx, ip, { strict: true });
    profiles.push({
      ecs,
      group: grp === '' ? 'Default' : grp,
      profile: luaField(row, 'profile'),
    });
  }
  // show-user.sh:12 — first acct= across the rows (head -n1)
  const account = rows.flatMap((l) => luaFields(l, 'acct'))[0] ?? '';
  return {
    account,
    accountLimit: limitValue(limits, `@${account}`),
    profiles,
    user: usr,
    userLimit: limitValue(limits, usr),
  };
};
