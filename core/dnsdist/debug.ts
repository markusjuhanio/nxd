// core/dnsdist/debug.ts — debug.lua parsing and writing (ports
// debug-user.sh / debug-log.sh). setDebug rewrites the file as
// `return {` + `  ["user"] = epoch,` lines + `}` via installAs;
// getDebugState reads one user's expiry for debug-log.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseDebugMinutes } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists, rmForce } from '../runtime/fsx.ts';
import { parseUsersLua, requireUser, resolveUser } from '../users/users.ts';
import { installAs } from './dnsdist.ts';

// 723c29b:dns/scripts/check/debug-user.sh:28 — the writer's own charset is
// [a-z0-9_]+; leading whitespace allowed like the grep '^\s*' pattern.
export const parseDebugLua = (text: string): Map<string, number> => {
  const map = new Map<string, number>();
  for (const line of text.split('\n')) {
    const m = /^\s*\["([a-z0-9_]+)"\] = ([0-9]+)/.exec(line);
    if (m) {
      map.set(m[1], Number(m[2]));
    }
  }
  return map;
};

// debug-user.sh:28-31 — the keep-filter's row iteration: grep -oP
// '^\s*\["\K[a-z0-9_]+"\] = [0-9]+' then IFS='"' read + non-digit strip
// yields [user, epochText] pairs in file order (duplicates preserved, like
// the bash while-loop). The epoch stays the raw digit string — bash keeps
// it a string, compares it with [ ] decimal and prints it back verbatim
// (leading zeros survive a rewrite). Same line grammar as parseDebugLua.
export const debugEntries = (text: string): [string, string][] => {
  const out: [string, string][] = [];
  for (const line of text.split('\n')) {
    const m = /^\s*\["([a-z0-9_]+)"\] = ([0-9]+)/.exec(line);
    if (m) {
      out.push([m[1], m[2]]);
    }
  }
  return out;
};

// debug-user.sh:33-35 — the writer: `return {` + `  ["user"] = epoch,`
// lines + `}`; epochs print verbatim like bash's $e.
export const renderDebugLua = (
  entries: readonly (readonly [string, string])[],
): string => {
  const lines = ['return {'];
  for (const [u, e] of entries) {
    lines.push(`  ["${u}"] = ${e},`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
};

// debug-user.sh:10-44 — the on/off write path, order preserved: resolve +
// user= check (requireUser's messages) → nxd_public refusal → minutes
// parse → debug.lua rewrite → off removes the RAM log. Throws NxdError
// for the reported failures; ExecError (the install) propagates to
// runMain — the old inline execCode catch mapped it identically.
export const setDebug = async (
  ctx: ServerContext,
  arg: string,
  minutesArg: string,
): Promise<{ expiresAt: number | null; user: string }> => {
  const usr = requireUser(readIfExists(ctx.usersLua) ?? '', arg);
  // debug-user.sh:15-16 — the public profiles are shared; the public
  // page promises looked-up names are not stored
  if (usr === 'nxd_public') {
    throw new NxdError(
      'invalid',
      'debug mode is not allowed for nxd_public (shared public profiles)',
    );
  }
  // debug-user.sh:17-22 — NOW=$(date +%s); ARG=off → EXP empty, else
  // 1-60 minutes → EXP = NOW + ARG*60
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const parsed = parseDebugMinutes(minutesArg);
  if (parsed === null) {
    throw new NxdError('invalid', 'minutes must be 1-60, or off');
  }
  const exp = parsed === 'off' ? null : nowSec + parsed * 60;
  // debug-user.sh:24-35 — rewrite debug.lua: keep other users' running
  // modes (u != USR && [ e -gt NOW ]), drop expired, append [USR]=EXP.
  // The [ ] decimal compare's int64-overflow emulation is dropped — a
  // past-2^53 epoch is now kept (plan Limits).
  const kept = debugEntries(readIfExists(ctx.debugLua) ?? '').filter(
    ([u, e]) => u !== usr && Number(e) > nowSec,
  );
  if (exp !== null) {
    kept.push([usr, String(exp)]);
  }
  // debug-user.sh:35-37 — mktemp + install -m 640 -o root -g _dnsdist
  const tmp = join(
    dirname(ctx.debugLua),
    `.${basename(ctx.debugLua)}.${randomBytes(6).toString('hex')}`,
  );
  writeFileSync(tmp, renderDebugLua(kept));
  await installAs(ctx, tmp, ctx.debugLua);
  // debug-user.sh:39-44 — off deletes the RAM log (set -e: an rm
  // failure exits before the echo); on prints the expiry
  if (exp === null) {
    const logPath = join(ctx.debugDir, `${usr}.log`);
    const reason = rmForce(logPath);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${logPath}': ${reason}`);
    }
  }
  return { expiresAt: exp, user: usr };
};

// debug-log.sh:6-13 — resolve (no users.lua existence check — the same
// read the bash's resolve_user does), then the expiry out of debug.lua.
// Returns the expiry + the log path; off/expired throws not-found.
export const getDebugState = (
  ctx: ServerContext,
  arg: string,
): { expiresAt: number; logPath: string; user: string } => {
  const r = resolveUser(parseUsersLua(readIfExists(ctx.usersLua) ?? ''), arg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const exp = parseDebugLua(readIfExists(ctx.debugLua) ?? '').get(usr);
  if (exp === undefined || exp <= nowSec) {
    throw new NxdError(
      'not-found',
      `debug is not on for ${usr} (start: debug-user ${usr} [minutes])`,
    );
  }
  return {
    expiresAt: exp,
    logPath: join(ctx.debugDir, `${usr}.log`),
    user: usr,
  };
};
