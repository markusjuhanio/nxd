// core/users/lifecycle.ts — the user write side: add user (name,
// the 'default' profile, an optional rate limit), delete user
// (all profiles, the limit, the user-level own-domain rows), set
// the stats and threat-log flags. addUser's quota and duplicate
// checks run inside addProfile's transaction through its checks
// hook; the flag writes go through writeStore. Typed: data out,
// NxdError / ExecError on failure, no io/prompts/exit codes.
import type { DatabaseSync } from 'node:sqlite';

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
// 'default' profile, then the optional rate limit. the user/profile
// quota and duplicate-user checks run inside addProfile's
// transaction so the user, the profile and the checks commit
// together; the account existence check runs outside it. the quota
// check counts the one new profile (+1).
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

  // only the account existence is checked here; the quota and
  // duplicate checks run inside addProfile's transaction through the
  // checks hook below.
  const accountRow = readAccountRow(ctx, account);
  if (accountRow === null) {
    throw new NxdError('not-found', `unknown account: ${account}`);
  }

  // an addProfile failure propagates and addUser stops before the
  // limit write.
  const first = await addProfile(ctx, account, name, 'default', {
    checks: (database) => {
      const row = getAccountRow(database, account);
      if (row === null) {
        throw new NxdError('not-found', `unknown account: ${account}`);
      }

      const userCount = listUserRows(database).filter(
        (userRow) => userRow.acct === account,
      ).length;
      const parsedMaxUsers = parseInt64(row.maxUsers);
      if (parsedMaxUsers === null || BigInt(userCount) >= parsedMaxUsers) {
        throw new NxdError(
          'limit',
          `user limit reached for ${account} (${userCount}/${row.maxUsers})`,
        );
      }

      const profileCount = listProfileRows(database, account).length;
      const parsedMaxProfiles = parseInt64(row.maxProfiles);
      if (
        parsedMaxProfiles === null ||
        BigInt(profileCount) + 1n > parsedMaxProfiles
      ) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${account} (${profileCount}/${row.maxProfiles})`,
        );
      }

      if (getUserRow(database, account, name) !== null) {
        throw new NxdError(
          'conflict',
          `user already exists: ${userKey(account, name)}`,
        );
      }
    },
  });

  // an empty or zero qps writes no limit.
  const parsedQps = parseInt64(qpsLimit);
  const effectiveLimit = parsedQps !== null && parsedQps > 0n ? qpsLimit : null;
  if (effectiveLimit !== null) {
    await applyRateLimit(ctx, { account, kind: 'user', user: name }, qpsLimit);
  }

  return {
    added: [first],
    limit: effectiveLimit,
    user: userKey(account, name),
  };
};

export interface DeleteUserResult {
  deleted: string[];
  stopped?: { cause: string; profile: string };
}

// deleteUser — the profiles loop stops at the first failed delete and
// reports which one; the remaining cleanup (the limit removal) runs
// only after all profiles are gone. failures propagate. each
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
  // a command passes the list it printed in its prompt; API callers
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

  // the dnsdist BINDS guard runs up front: a bound profile anywhere
  // in the list refuses the whole delete before the first row is
  // touched.
  for (const profile of profileNames) {
    assertProfileUnbound(ctx, account, user, profile);
  }

  // each deleted profile is reported through onDeleted right away, so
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

type ProfileFlagWriter = (
  database: DatabaseSync,
  account: string,
  user: string,
  flagOff: boolean,
) => number;

type ProfileFlagCleanup = (
  ctx: ServerContext,
  account: string,
  user: string,
  nowMilliseconds: number,
) => void;

// setUserProfileFlag — the shared stats/threat-log flag flow: the mode
// check runs before the existence check, the flag write is one
// transaction, and 'off' drops the user's past rows after the commit.
const setUserProfileFlag = async (
  ctx: ServerContext,
  account: string,
  user: string,
  mode: string,
  options: {
    auditAction: string;
    cleanup: ProfileFlagCleanup;
    writeFlag: ProfileFlagWriter;
  },
): Promise<void> => {
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  const key = userKey(account, user);
  await writeStore(
    ctx,
    (database) => {
      if (getUserRow(database, account, user) === null) {
        throw new NxdError('not-found', `user not found: ${key}`);
      }

      options.writeFlag(database, account, user, mode === 'off');
      return key;
    },
    { audit: `${options.auditAction} ${key} ${mode}` },
  );

  if (mode === 'off') {
    options.cleanup(
      ctx,
      account,
      user,
      ctx.dependencies.nowMilliseconds ?? Date.now(),
    );
  }
};

// setUserStats — sets the stats flag on every profile row of one
// user; 'off' also drops the user's past stats rows.
export const setUserStats = async (
  ctx: ServerContext,
  account: string,
  user: string,
  mode: string,
): Promise<void> => {
  await setUserProfileFlag(ctx, account, user, mode, {
    auditAction: 'set-stats',
    cleanup: deleteUserStatsRows,
    writeFlag: setProfileStatsOff,
  });
};

// setUserThreatlog — sets the threat-log flag on every profile row of
// one user; 'off' also drops the user's past threat-log lines.
export const setUserThreatlog = async (
  ctx: ServerContext,
  account: string,
  user: string,
  mode: string,
): Promise<void> => {
  await setUserProfileFlag(ctx, account, user, mode, {
    auditAction: 'set-threats',
    cleanup: deleteUserThreatLogLines,
    writeFlag: setProfileThreatlogOff,
  });
};
