// core/dnsdist/debug.ts — the debug_expiries write path (debug-user)
// and the expiry read behind debug-log (ports debug-user.sh /
// debug-log.sh). setDebug commits one writeStore transaction — the
// target user's rows and every expired row deleted, the new expiry
// inserted — and republishes the bundle; C2-2 deleted debug.lua and
// renderDebugLua. getDebugState reads the store's debug_expiries
// (last-in-seq-wins like the old file's Lua table).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { readFields } from '../pure/format.ts';
import { parseDebugMinutes } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { rmForce } from '../runtime/fsx.ts';
import {
  deleteDebugRows,
  getUserRow,
  insertDebugRow,
  listDebugRows,
  readStore,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { resolveStoreUser } from '../users/users.ts';

// debug-user.sh:10-44 — the on/off write path, order preserved: resolve +
// user= check on the store's users table → nxd_public refusal → minutes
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
    { audit: `debug-user ${usr} ${minutesArg}` },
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

// debug-log.sh:6-13 — resolve (no existence check — the same read the
// bash's resolve_user does), then the expiry out of debug_expiries.
// Returns the expiry + the log path; off/expired throws not-found.
export const getDebugState = (
  ctx: ServerContext,
  arg: string,
): { expiresAt: number; logPath: string; user: string } => {
  const usr = resolveStoreUser(ctx, arg);
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  // last-in-seq-wins like the old parseDebugLua Map.set (b3-2)
  const expiries = new Map<string, number>();
  for (const d of readStore(ctx.dataDb, listDebugRows) ?? []) {
    expiries.set(d.user, Number(d.epoch));
  }
  const exp = expiries.get(usr);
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

const ESC = '\u001b';

// debug-log.sh output lines end with the result field — dnsdist.conf's
// debugLog writes `HH:MM:SS profile TYPE name result` (:84-85) and the
// last readFields var keeps `blocked (<reason>)` whole. Map the result
// to the live palette; anything unlisted returns the line unchanged.
export const colorDebugLine = (line: string): string => {
  const result = readFields(line, 5)[4];
  const col =
    result === 'ok'
      ? '32'
      : result.startsWith('blocked (')
        ? '31'
        : result === 'safesearch'
          ? '33'
          : result === 'refused (limit)'
            ? '35'
            : null;
  return col === null ? line : `${ESC}[${col}m${line}${ESC}[0m`;
};
