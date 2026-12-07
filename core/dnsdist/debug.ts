// core/dnsdist/debug.ts — the debug_expiries write path (debug-user)
// and the expiry read behind debug-log. setDebug commits one
// writeStore transaction — the target user's rows and every expired
// row deleted, the new expiry inserted — and republishes the bundle.
// getDebugState reads the store's debug_expiries (last-in-seq-wins).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { userKey } from '../pure/format.ts';
import { parseDebugMinutes } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { forceRemoveFile } from '../runtime/fsx.ts';
import { readStore } from '../store/db.ts';
import {
  deleteDebugRows,
  insertDebugRow,
  listDebugRows,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { requireStoreUser } from '../users/users.ts';

// the on/off write path, order preserved: resolve +
// user= check on the store's users table → nxd_public refusal → minutes
// parse → one writeStore transaction → off removes the RAM log. Throws
// NxdError for the reported failures; a publish failure leaves the DB
// committed and the audit line written like the other store writers.
export const setDebug = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  minutesArg: string,
): Promise<{ expiresAt: number | null; user: string }> => {
  const pair = requireStoreUser(ctx, acct, user);
  const usr = userKey(pair.acct, pair.user);

  // the public profiles are shared, and the public page promises
  // looked-up names are not stored
  if (pair.acct === 'nxd' && pair.user === 'public') {
    throw new NxdError(
      'invalid',
      'debug mode is not allowed for nxd/public (shared public profiles)',
    );
  }

  // off → no expiry, else 1-60 minutes → now + minutes*60
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  const parsed = parseDebugMinutes(minutesArg);
  if (parsed === null) {
    throw new NxdError('invalid', 'minutes must be 1-60, or off');
  }
  const exp = parsed === 'off' ? null : nowSec + parsed * 60;

  // one transaction: the target user's rows and every expired row go,
  // the new expiry appends in seq order
  await writeStore(
    ctx,
    (db) => {
      deleteDebugRows(db, pair.acct, pair.user, nowSec);
      if (exp !== null) {
        insertDebugRow(db, pair.acct, pair.user, String(exp));
      }
    },
    { audit: `debug-user ${usr} ${minutesArg}` },
  );

  // off deletes the RAM log; an rm failure throws. The log file name
  // is the pair joined with '-' — dnsdist's gsub writes the same.
  if (exp === null) {
    const logPath = join(ctx.debugDir, `${pair.acct}-${pair.user}.log`);
    const reason = forceRemoveFile(logPath);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${logPath}': ${reason}`);
    }
  }
  return { expiresAt: exp, user: usr };
};

// resolve (no existence check), then the expiry out of debug_expiries.
// Returns the expiry + the log path; off/expired throws not-found.
export const getDebugState = (
  ctx: ServerContext,
  acct: string,
  user: string,
): { expiresAt: number; logPath: string; user: string } => {
  const pair = requireStoreUser(ctx, acct, user);
  const usr = userKey(pair.acct, pair.user);
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );

  // last-in-seq-wins
  const expiries = new Map<string, number>();
  for (const d of readStore(ctx.dataDb, listDebugRows) ?? []) {
    expiries.set(userKey(d.acct, d.user), Number(d.epoch));
  }

  const exp = expiries.get(usr);
  if (exp === undefined || exp <= nowSec) {
    throw new NxdError(
      'not-found',
      `debug is not on for ${usr} (start: debug-user ${pair.acct} ${pair.user} [minutes])`,
    );
  }
  return {
    expiresAt: exp,
    logPath: join(ctx.debugDir, `${pair.acct}-${pair.user}.log`),
    user: usr,
  };
};
