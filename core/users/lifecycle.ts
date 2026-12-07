// core/users/lifecycle.ts — the user write side: add user (account
// and name plus the 'default' and 'none' profiles plus an optional
// rate limit), delete user (all profiles, the limit and the
// user-level own-domain rows), set the stats and threat-log flags.
// Typed: data out, NxdError / ExecError on failure, no io, no
// prompts, no exit codes. addUser's quota and duplicate checks run
// inside addProfile's transaction through its checks hook;
// setUserStats and setUserThreatlog write the profiles flag columns
// through writeStore.
import type { ServerContext } from '../runtime/context.ts';

import { accountRow } from '../accounts/accounts.ts';
import { applyLimit, storeLimits } from '../dnsdist/limits.ts';
import { statsDrop, threatDrop } from '../dnsdist/stats.ts';
import {
  type AddedProfile,
  addProfile,
  checkProfileBind,
  deleteProfile,
} from '../profiles/lifecycle.ts';
import { userKey } from '../pure/format.ts';
import {
  isValidQpsLimit,
  isValidUserName,
  parseInt64,
} from '../pure/validate.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import {
  getAccountRow,
  getUserRow,
  listProfileRows,
  listUserRows,
  setProfileStatsOff,
  setProfileThreatlogOff,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { storeProfileRefs } from './users.ts';

export interface AddUserResult {
  added: AddedProfile[];
  limit: string | null;
  user: string;
}

// addUser — the quota and duplicate checks, then addProfile for the
// 'default' profile and the 'none' profile ('none' filters no
// categories — PROFILE_CATEGORY_SETS has no entry for it), then the
// optional rate limit. The user/profile quota and duplicate-user
// checks run inside addProfile's transaction so the user, the
// profiles and the checks commit together; the account existence
// check runs outside it. The quota check counts both profiles (+2).
// If the 'none' add fails after 'default' committed, the error
// propagates and the user keeps 'default' only — the first profile
// is not rolled back.
export const addUser = async (
  ctx: ServerContext,
  acct: string,
  name: string,
  qps: string,
): Promise<AddUserResult> => {
  if (!isValidUserName(name)) {
    throw new NxdError(
      'invalid',
      'name: a-z and 0-9, start with a letter, max 16 chars',
    );
  }

  if (qps !== '' && !isValidQpsLimit(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }

  // Only the account existence is checked here; the quota and
  // duplicate checks run inside addProfile's transaction through the
  // checks hook below.
  const acctRow = accountRow(ctx, acct);
  if (acctRow === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }

  // An addProfile failure propagates and addUser stops before the
  // limit write.
  const first = await addProfile(ctx, acct, name, 'default', {
    checks: (db) => {
      const row = getAccountRow(db, acct);
      if (row === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }

      const users = listUserRows(db).filter((r) => r.acct === acct).length;
      const muN = parseInt64(row.maxUsers);
      if (muN === null || BigInt(users) >= muN) {
        throw new NxdError(
          'limit',
          `user limit reached for ${acct} (${users}/${row.maxUsers})`,
        );
      }

      const profs = listProfileRows(db, acct).length;
      const mpN = parseInt64(row.maxProfiles);
      if (mpN === null || BigInt(profs) + 2n > mpN) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${acct} (${profs}/${row.maxProfiles})`,
        );
      }

      if (getUserRow(db, acct, name) !== null) {
        throw new NxdError(
          'conflict',
          `user already exists: ${userKey(acct, name)}`,
        );
      }
    },
  });

  // No checks hook here — the user exists now and addProfile's own
  // duplicate and account-quota checks still run inside its
  // transaction.
  const none = await addProfile(ctx, acct, name, 'none');

  // An empty or zero qps writes no limit.
  const qn = parseInt64(qps);
  if (qn !== null && qn > 0n) {
    await applyLimit(ctx, { acct, kind: 'user', user: name }, qps);
  }

  return {
    added: [first, none],
    limit: qn !== null && qn > 0n ? qps : null,
    user: userKey(acct, name),
  };
};

export interface DeleteUserResult {
  deleted: string[];
  stopped?: { cause: string; profile: string };
}

// deleteUser — the profiles loop stops at the first failed delete and
// reports which one; the remaining cleanup (the limit removal) runs
// only after all profiles are gone. Failures propagate. Each
// deleteProfile is its own audited transaction; the users row
// disappears with the last profile and that transaction drops the
// user-level own-domain rows with it.
export const deleteUser = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  opts?: { onDeleted?: (prof: string) => void; profs?: string[] },
): Promise<DeleteUserResult> => {
  // A command passes the list it printed in its prompt; API callers
  // omit it and the list comes from the store's profile rows in seq
  // order.
  const list =
    opts?.profs ??
    storeProfileRefs(ctx)
      .filter((r) => r.acct === acct && r.user === user)
      .map((r) => r.profile);
  if (list.length === 0) {
    throw new NxdError('not-found', `user not found: ${userKey(acct, user)}`);
  }

  // The dnsdist BINDS guard runs up front: a bound profile anywhere
  // in the list refuses the whole delete before the first row is
  // touched.
  for (const prof of list) {
    checkProfileBind(ctx, acct, user, prof);
  }

  // Each deleted profile is reported through onDeleted right away, so
  // a later failure cannot hide the progress already reported.
  const deleted: string[] = [];
  for (const prof of list) {
    try {
      await deleteProfile(ctx, acct, user, prof);
    } catch (err) {
      return { deleted, stopped: { cause: errorText(err), profile: prof } };
    }
    deleted.push(prof);
    opts?.onDeleted?.(prof);
  }

  if (storeLimits(ctx).has(userKey(acct, user))) {
    await applyLimit(ctx, { acct, kind: 'user', user }, '0'); // a failure propagates
  }

  return { deleted };
};

// setUserStats — sets the stats flag on every profile row of one
// user; 'off' also drops the user's past stats rows. The mode check
// runs before the existence check. The flag write is one transaction
// over profiles.stats_off.
export const setUserStats = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  mode: string,
): Promise<void> => {
  // The mode check runs before the row-existence check.
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  await writeStore(
    ctx,
    (db) => {
      if (getUserRow(db, acct, user) === null) {
        throw new NxdError(
          'not-found',
          `user not found: ${userKey(acct, user)}`,
        );
      }

      setProfileStatsOff(db, acct, user, mode === 'off');
      return userKey(acct, user);
    },
    { audit: `set-stats ${userKey(acct, user)} ${mode}` },
  );

  if (mode === 'off') {
    statsDrop(ctx, acct, user, ctx.dependencies.nowMilliseconds ?? Date.now());
  }
};

export const setUserThreatlog = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  mode: string,
): Promise<void> => {
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  await writeStore(
    ctx,
    (db) => {
      if (getUserRow(db, acct, user) === null) {
        throw new NxdError(
          'not-found',
          `user not found: ${userKey(acct, user)}`,
        );
      }

      setProfileThreatlogOff(db, acct, user, mode === 'off');
      return userKey(acct, user);
    },
    { audit: `set-threats ${userKey(acct, user)} ${mode}` },
  );

  if (mode === 'off') {
    threatDrop(ctx, acct, user, ctx.dependencies.nowMilliseconds ?? Date.now());
  }
};
