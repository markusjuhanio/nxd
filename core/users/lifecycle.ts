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

import { readAccountRow } from '../accounts/accounts.ts';
import { applyRateLimit, readLimitMap } from '../dnsdist/limits.ts';
import {
  deleteUserStatsRows,
  deleteUserThreatLogLines,
} from '../dnsdist/stats.ts';
import {
  type AddedProfile,
  addProfile,
  assertProfileUnbound,
  deleteProfile,
} from '../profiles/lifecycle.ts';
import { userKey } from '../pure/format.ts';
import {
  isValidQpsLimit,
  isValidUserName,
  parseInt64,
} from '../pure/validate.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import { writeStore } from '../store/publish.ts';
import { getAccountRow } from '../store/tables/accounts.ts';
import {
  getUserRow,
  listProfileRows,
  listUserRows,
  setProfileStatsOff,
  setProfileThreatlogOff,
} from '../store/tables/users.ts';
import { readProfileRefs } from './users.ts';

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
  account: string,
  name: string,
  qpsLimit: string,
): Promise<AddUserResult> => {
  if (!isValidUserName(name)) {
    throw new NxdError(
      'invalid',
      'name: a-z and 0-9, start with a letter, max 16 chars',
    );
  }

  if (qpsLimit !== '' && !isValidQpsLimit(qpsLimit)) {
    throw new NxdError('invalid', 'limit must be a number');
  }

  // Only the account existence is checked here; the quota and
  // duplicate checks run inside addProfile's transaction through the
  // checks hook below.
  const accountRow = readAccountRow(ctx, account);
  if (accountRow === null) {
    throw new NxdError('not-found', `unknown account: ${account}`);
  }

  // An addProfile failure propagates and addUser stops before the
  // limit write.
  const first = await addProfile(ctx, account, name, 'default', {
    checks: (db) => {
      const row = getAccountRow(db, account);
      if (row === null) {
        throw new NxdError('not-found', `unknown account: ${account}`);
      }

      const userCount = listUserRows(db).filter(
        (userRow) => userRow.acct === account,
      ).length;
      const parsedMaxUsers = parseInt64(row.maxUsers);
      if (parsedMaxUsers === null || BigInt(userCount) >= parsedMaxUsers) {
        throw new NxdError(
          'limit',
          `user limit reached for ${account} (${userCount}/${row.maxUsers})`,
        );
      }

      const profileCount = listProfileRows(db, account).length;
      const parsedMaxProfiles = parseInt64(row.maxProfiles);
      if (
        parsedMaxProfiles === null ||
        BigInt(profileCount) + 2n > parsedMaxProfiles
      ) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${account} (${profileCount}/${row.maxProfiles})`,
        );
      }

      if (getUserRow(db, account, name) !== null) {
        throw new NxdError(
          'conflict',
          `user already exists: ${userKey(account, name)}`,
        );
      }
    },
  });

  // No checks hook here — the user exists now and addProfile's own
  // duplicate and account-quota checks still run inside its
  // transaction.
  const none = await addProfile(ctx, account, name, 'none');

  // An empty or zero qps writes no limit.
  const parsedQps = parseInt64(qpsLimit);
  if (parsedQps !== null && parsedQps > 0n) {
    await applyRateLimit(ctx, { account, kind: 'user', user: name }, qpsLimit);
  }

  return {
    added: [first, none],
    limit: parsedQps !== null && parsedQps > 0n ? qpsLimit : null,
    user: userKey(account, name),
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
  account: string,
  user: string,
  opts?: {
    onDeleted?: (profile: string) => void;
    profiles?: string[];
  },
): Promise<DeleteUserResult> => {
  // A command passes the list it printed in its prompt; API callers
  // omit it and the list comes from the store's profile rows in seq
  // order.
  const profileNames =
    opts?.profiles ??
    readProfileRefs(ctx)
      .filter(
        (profileRef) => profileRef.acct === account && profileRef.user === user,
      )
      .map((profileRef) => profileRef.profile);
  if (profileNames.length === 0) {
    throw new NxdError(
      'not-found',
      `user not found: ${userKey(account, user)}`,
    );
  }

  // The dnsdist BINDS guard runs up front: a bound profile anywhere
  // in the list refuses the whole delete before the first row is
  // touched.
  for (const profile of profileNames) {
    assertProfileUnbound(ctx, account, user, profile);
  }

  // Each deleted profile is reported through onDeleted right away, so
  // a later failure cannot hide the progress already reported.
  const deleted: string[] = [];
  for (const profile of profileNames) {
    try {
      await deleteProfile(ctx, account, user, profile);
    } catch (err) {
      return { deleted, stopped: { cause: errorText(err), profile } };
    }
    deleted.push(profile);
    opts?.onDeleted?.(profile);
  }

  if (readLimitMap(ctx).has(userKey(account, user))) {
    await applyRateLimit(ctx, { account, kind: 'user', user }, '0'); // a failure propagates
  }

  return { deleted };
};

// setUserStats — sets the stats flag on every profile row of one
// user; 'off' also drops the user's past stats rows. The mode check
// runs before the existence check. The flag write is one transaction
// over profiles.stats_off.
export const setUserStats = async (
  ctx: ServerContext,
  account: string,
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
      if (getUserRow(db, account, user) === null) {
        throw new NxdError(
          'not-found',
          `user not found: ${userKey(account, user)}`,
        );
      }

      setProfileStatsOff(db, account, user, mode === 'off');
      return userKey(account, user);
    },
    { audit: `set-stats ${userKey(account, user)} ${mode}` },
  );

  if (mode === 'off') {
    deleteUserStatsRows(
      ctx,
      account,
      user,
      ctx.dependencies.nowMilliseconds ?? Date.now(),
    );
  }
};

export const setUserThreatlog = async (
  ctx: ServerContext,
  account: string,
  user: string,
  mode: string,
): Promise<void> => {
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  await writeStore(
    ctx,
    (db) => {
      if (getUserRow(db, account, user) === null) {
        throw new NxdError(
          'not-found',
          `user not found: ${userKey(account, user)}`,
        );
      }

      setProfileThreatlogOff(db, account, user, mode === 'off');
      return userKey(account, user);
    },
    { audit: `set-threats ${userKey(account, user)} ${mode}` },
  );

  if (mode === 'off') {
    deleteUserThreatLogLines(
      ctx,
      account,
      user,
      ctx.dependencies.nowMilliseconds ?? Date.now(),
    );
  }
};
