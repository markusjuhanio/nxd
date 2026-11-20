// core/dnsdist/debug.ts — the debug_expiries write path (debug-user)
// and the debug.lua reader debug-log still uses until b3 (ports
// debug-user.sh / debug-log.sh). setDebug commits one writeStore
// transaction — the target user's rows and every expired row deleted,
// the new expiry inserted — and publishes only the generated debug.lua;
// the mktemp+installAs rewrite is gone. getDebugState, parseDebugLua
// and renderDebugLua stay (the last feeds core/store/render.ts).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { parseDebugMinutes } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists, rmForce } from '../runtime/fsx.ts';
import {
  deleteDebugRows,
  getUserRow,
  insertDebugRow,
  readStore,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import {
  parseUsersLua,
  resolveStoreUser,
  resolveUser,
} from '../users/users.ts';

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
// user= check on the store's users table (requireUser's file read is
// gone — users.lua is generated now) → nxd_public refusal → minutes
// parse → one writeStore transaction → off removes the RAM log. Throws
// NxdError for the reported failures; a publish failure leaves the DB
// committed and the audit line written like the other store writers.
export const setDebug = async (
  ctx: ServerContext,
  arg: string,
  minutesArg: string,
): Promise<{ expiresAt: number | null; user: string }> => {
  const usr = resolveStoreUser(ctx, arg);
  const exists =
    readStore(ctx.dataDb, (db) => getUserRow(db, usr) !== null) ?? false;
  if (!exists) {
    throw new NxdError('not-found', `user not found: ${usr}`);
  }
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
  // debug-user.sh:24-35 — the keep-filter as a delete: the target user's
  // rows and every expired row go (the bash kept u != USR && [ e -gt
  // NOW ]), the new expiry appends in seq (file) order.
  await writeStore(
    ctx,
    (db) => {
      deleteDebugRows(db, usr, nowSec);
      if (exp !== null) {
        insertDebugRow(db, usr, String(exp));
      }
    },
    { audit: `debug-user ${usr} ${minutesArg}`, files: ['debug.lua'] },
  );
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
