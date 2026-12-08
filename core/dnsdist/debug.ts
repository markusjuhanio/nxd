// core/dnsdist/debug.ts — the debug_expiries write path used by
// debug-user and the expiry read behind debug-log. setDebugMode commits
// one writeStore transaction — the target user's rows and every expired
// row deleted, the new expiry inserted — and republishes the bundle.
// getDebugState reads the store's debug_expiries (last row in sequence wins).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { userKey } from '../pure/format.ts';
import { parseDebugMinutes } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { forceRemoveFile } from '../runtime/fsx.ts';
import { readStore } from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import {
  deleteDebugRows,
  insertDebugRow,
  listDebugRows,
} from '../store/tables/debug.ts';
import { requireUser } from '../users/users.ts';

// Set or clear debug mode. The order is: resolve the user, refuse the
// shared public profiles, parse the minutes, write one store transaction,
// then remove the RAM log when debug mode turns off. NxdError carries the
// reported failures; a publish failure leaves the database committed and
// the audit line written like the other store writers.
export const setDebugMode = async (
  context: ServerContext,
  account: string,
  user: string,
  minutesText: string,
): Promise<{ expiresAt: number | null; user: string }> => {
  const userPair = requireUser(context, account, user);
  const userKeyText = userKey(userPair.acct, userPair.user);

  // The public profiles are shared, and the public page promises
  // looked-up names are not stored.
  if (userPair.acct === 'nxd' && userPair.user === 'public') {
    throw new NxdError(
      'invalid',
      'debug mode is not allowed for nxd/public (shared public profiles)',
    );
  }

  // off means no expiry; otherwise 1-60 minutes means now + minutes * 60.
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  const parsedMinutes = parseDebugMinutes(minutesText);
  if (parsedMinutes === null) {
    throw new NxdError('invalid', 'minutes must be 1-60, or off');
  }
  const expiresAt =
    parsedMinutes === 'off' ? null : nowSeconds + parsedMinutes * 60;

  // One transaction removes the target user's rows and every expired row,
  // then appends the new expiry in sequence order.
  await writeStore(
    context,
    (db) => {
      deleteDebugRows(db, userPair.acct, userPair.user, nowSeconds);
      if (expiresAt !== null) {
        insertDebugRow(db, userPair.acct, userPair.user, String(expiresAt));
      }
    },
    { audit: `debug-user ${userKeyText} ${minutesText}` },
  );

  // Turning debug mode off deletes the RAM log. An rm failure throws.
  // The log file name joins the pair with '-', the same name dnsdist writes.
  if (expiresAt === null) {
    const logPath = join(
      context.debugDir,
      `${userPair.acct}-${userPair.user}.log`,
    );
    const reason = forceRemoveFile(logPath);
    if (reason !== null) {
      throw new NxdError('failed', `rm: cannot remove '${logPath}': ${reason}`);
    }
  }
  return { expiresAt, user: userKeyText };
};

// Resolve the user without an existence check, then read the expiry from
// debug_expiries. Returns the expiry and log path; off or expired throws
// not-found.
export const getDebugState = (
  context: ServerContext,
  account: string,
  user: string,
): { expiresAt: number; logPath: string; user: string } => {
  const userPair = requireUser(context, account, user);
  const userKeyText = userKey(userPair.acct, userPair.user);
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );

  // When several rows exist for one user, the row with the highest sequence wins.
  const expiryByUserKey = new Map<string, number>();
  for (const debugRow of readStore(context.dataDb, listDebugRows) ?? []) {
    expiryByUserKey.set(
      userKey(debugRow.acct, debugRow.user),
      Number(debugRow.epoch),
    );
  }

  const expiresAt = expiryByUserKey.get(userKeyText);
  if (expiresAt === undefined || expiresAt <= nowSeconds) {
    throw new NxdError(
      'not-found',
      `debug is not on for ${userKeyText} (start: debug-user ${userPair.acct} ${userPair.user} [minutes])`,
    );
  }
  return {
    expiresAt,
    logPath: join(context.debugDir, `${userPair.acct}-${userPair.user}.log`),
    user: userKeyText,
  };
};
