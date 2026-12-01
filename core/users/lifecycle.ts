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
import { parseInt64, validQps, validUserName } from '../pure/validate.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import {
  getAccountRow,
  getUserRow,
  listProfileRows,
  listUserRows,
  setProfileStats,
  setProfileThreatlog,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { resolveStoreUser, resolveUser, storeProfilePairs } from './users.ts';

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
  if (!validUserName(name)) {
    throw new NxdError(
      'invalid',
      'name: a-z and 0-9, start with a letter, max 16 chars',
    );
  }

  if (qps !== '' && !validQps(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }

  // Only the account existence is checked here; the quota and
  // duplicate checks run inside addProfile's transaction through the
  // checks hook below.
  const acctRow = accountRow(ctx, acct);
  if (acctRow === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }

  const usr = `${acct}_${name}`;

  // An addProfile failure propagates and addUser stops before the
  // limit write.
  const first = await addProfile(ctx, usr, 'default', acct, {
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

      const profs = listProfileRows(db).filter((p) => p.acct === acct).length;
      const mpN = parseInt64(row.maxProfiles);
      if (mpN === null || BigInt(profs) + 2n > mpN) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${acct} (${profs}/${row.maxProfiles})`,
        );
      }

      if (getUserRow(db, usr) !== null) {
        throw new NxdError('conflict', `user already exists: ${usr}`);
      }
    },
  });

  // No checks hook here — the user exists now and addProfile's own
  // duplicate and account-quota checks still run inside its
  // transaction.
  const none = await addProfile(ctx, usr, 'none', acct);

  // An empty or zero qps writes no limit.
  const qn = parseInt64(qps);
  if (qn !== null && qn > 0n) {
    await applyLimit(ctx, usr, qps);
  }

  return {
    added: [first, none],
    limit: qn !== null && qn > 0n ? qps : null,
    user: usr,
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
  usrArg: string,
  opts?: { onDeleted?: (prof: string) => void; profs?: string[] },
): Promise<DeleteUserResult> => {
  const usr = resolveStoreUser(ctx, usrArg);

  // A command passes the list it printed in its prompt; API callers
  // omit it and the list comes from the store's profile rows in seq
  // order.
  const list =
    opts?.profs ??
    storeProfilePairs(ctx)
      .filter(([u]) => u === usr)
      .map(([, p]) => p);
  if (list.length === 0) {
    throw new NxdError(
      'not-found',
      `user not found: ${usr} (use the full id, e.g. nxd_public)`,
    );
  }

  // The dnsdist BINDS guard runs up front: a bound profile anywhere
  // in the list refuses the whole delete before the first row is
  // touched.
  for (const prof of list) {
    checkProfileBind(ctx, usr, prof);
  }

  // Each deleted profile is reported through onDeleted right away, so
  // a later failure cannot hide the progress already reported.
  const deleted: string[] = [];
  for (const prof of list) {
    try {
      await deleteProfile(ctx, usr, prof);
    } catch (err) {
      return { deleted, stopped: { cause: errText(err), profile: prof } };
    }
    deleted.push(prof);
    opts?.onDeleted?.(prof);
  }

  if (storeLimits(ctx).has(usr)) {
    await applyLimit(ctx, usr, '0'); // a failure propagates
  }

  return { deleted };
};

// setUserStats — sets the stats flag on every profile row of one
// user; 'off' also drops the user's past stats rows. The mode check
// runs before the existence check. The flag write is one transaction
// over profiles.stats_off.
export const setUserStats = async (
  ctx: ServerContext,
  usrArg: string,
  mode: string,
): Promise<void> => {
  const usr = resolveStoreUser(ctx, usrArg);

  // The mode check runs before the row-existence check.
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  await writeStore(
    ctx,
    (db) => {
      const r = resolveUser(listUserRows(db), usrArg);
      if (!r.ok) {
        throw new NxdError('invalid', r.message);
      }

      const u = r.user;
      if (getUserRow(db, u) === null) {
        throw new NxdError('not-found', `user not found: ${u}`);
      }

      setProfileStats(db, u, mode === 'off');
      return u;
    },
    { audit: `set-stats ${usr} ${mode}` },
  );

  if (mode === 'off') {
    statsDrop(ctx, usr, ctx.deps.nowMs ?? Date.now());
  }
};

export const setUserThreatlog = async (
  ctx: ServerContext,
  usrArg: string,
  mode: string,
): Promise<void> => {
  const usr = resolveStoreUser(ctx, usrArg);

  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }

  await writeStore(
    ctx,
    (db) => {
      const r = resolveUser(listUserRows(db), usrArg);
      if (!r.ok) {
        throw new NxdError('invalid', r.message);
      }

      const u = r.user;
      if (getUserRow(db, u) === null) {
        throw new NxdError('not-found', `user not found: ${u}`);
      }

      setProfileThreatlog(db, u, mode === 'off');
      return u;
    },
    { audit: `set-threats ${usr} ${mode}` },
  );

  if (mode === 'off') {
    threatDrop(ctx, usr, ctx.deps.nowMs ?? Date.now());
  }
};
