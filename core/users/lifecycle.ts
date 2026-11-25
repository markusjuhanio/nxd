// core/users/lifecycle.ts — the user write side of the core/commands
// split (decision 2026-11-17, step 2): add user (account+name → 'default'
// + 'none' profiles + optional limit), delete user (all profiles + limit
// + user-level own-domain rows), set stats and threat-log flags. Typed:
// data out, NxdError / ExecError on failure, no io, no prompts, no exit
// codes. Roadmap 2 b2-3: addUser's quota/duplicate checks run inside
// addProfile's transaction via its checks hook; setUserStats and
// setUserThreatlog write their profiles flag columns through writeStore.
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
import { bashTestInt, validQps, validUserName } from '../pure/validate.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import {
  getAccountRow,
  getUserRow,
  listProfileRows,
  listUserRows,
  setProfileStats,
  setProfileThreatlog,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { resolveStoreUser, resolveUser, storeProfilePairs } from './users.ts';

export interface AddUserResult {
  added: AddedProfile[];
  limit: string | null;
  user: string;
}

// add-user — the account/name form's core: quota + duplicate checks,
// add-profile for the 'default' then the 'none' profile (none filters
// no categories — PROFILE_CATEGORY_SETS has no entry for it), then the
// optional rate limit. No output is captured: the decision keeps only
// the first three add lines of each profile on the command side, and an
// add-profile failure now propagates (the `| head -n 4` exit-code
// masking is gone). The user/profile quota and duplicate-user checks
// moved into addProfile's transaction (b2-3) so user + profiles +
// checks commit atomically; the account existence pre-check stays
// outside like deleteAccount's. The quota pre-check counts both
// profiles (+2); if the 'none' add fails after 'default' committed the
// error propagates and the user keeps 'default' only — no rollback of
// the first profile.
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
  // the account exists check (store row since b2-2); the
  // quota/duplicate checks themselves run inside addProfile's
  // transaction through the checks hook below
  const acctRow = accountRow(ctx, acct);
  if (acctRow === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // the full id; the duplicate check itself is in the txn
  const usr = `${acct}_${name}`;
  // add-profile "$USR" default "$ACCT" | head -n 4, then the same for
  // 'none'. The head masked the exit code; now an add-profile failure
  // propagates and add-user stops before the limit.
  const first = await addProfile(ctx, usr, 'default', acct, {
    checks: (db) => {
      const row = getAccountRow(db, acct);
      if (row === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }
      const users = listUserRows(db).filter((r) => r.acct === acct).length;
      const muN = bashTestInt(row.maxUsers);
      if (muN === null || BigInt(users) >= muN) {
        throw new NxdError(
          'limit',
          `user limit reached for ${acct} (${users}/${row.maxUsers})`,
        );
      }
      const profs = listProfileRows(db).filter((p) => p.acct === acct).length;
      const mpN = bashTestInt(row.maxProfiles);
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
  // the second profile: 'none' filters no blocklist categories. No
  // checks hook — the user exists now and addProfile's own duplicate +
  // account-quota checks still run inside its transaction.
  const none = await addProfile(ctx, usr, 'none', acct);
  // `qps ""` or "0" → no limit write (bash's
  // `[ "$QPS" -gt 0 ]` guard; a new user has no limit to remove)
  const qn = bashTestInt(qps);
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

// del-user — everything after the confirm (the command owns it): the
// profiles loop stops at the first failed delete and reports which one;
// the remaining cleanup (limit removal) runs only
// after all profiles are gone. The tolerated failures of the old code
// now propagate (decision: del-user stops swallowing relevant errors).
// Each deleteProfile is its own audited transaction; the users row
// disappears with the last profile and that transaction drops the
// user-level own-domain rows with it.
export const deleteUser = async (
  ctx: ServerContext,
  usrArg: string,
  opts?: { onDeleted?: (prof: string) => void; profs?: string[] },
): Promise<DeleteUserResult> => {
  const usr = resolveStoreUser(ctx, usrArg);
  // bash froze PROFS before `read` — the command passes the list it
  // printed in the prompt; API callers omit it and the list is derived
  // from the store's profile rows (seq order, b3-1)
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
  // C1 — the dnsdist BINDS guard up front: a bound profile anywhere in
  // the list refuses the whole delete before the first row is touched
  // (the MAC-client rule's replacement)
  for (const prof of list) {
    checkProfileBind(ctx, usr, prof);
  }
  // for PROF in $PROFS: del-profile … || stop. Each
  // deleted profile is reported live via onDeleted so a later cleanup
  // failure can't swallow the progress bash already showed.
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
  // a leftover user limit is removed when all profiles went
  // (limits table since b3-1 — the old `^ *USR = ` line grep)
  if (storeLimits(ctx).has(usr)) {
    await applyLimit(ctx, usr, '0'); // was tolerated; now propagates
  }
  return { deleted };
};

// set-stats — stats=true|false flag for every row of one user; 'off'
// additionally drops the user's past stats rows. The command owns
// usage/resolve; the mode + existence order here matches the bash. The
// flag write is one transaction over profiles.stats_off (b2-3).
export const setUserStats = async (
  ctx: ServerContext,
  usrArg: string,
  mode: string,
): Promise<void> => {
  const usr = resolveStoreUser(ctx, usrArg);
  // mode check BEFORE the row-existence check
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
  // stats_drop on 'off' (all profiles of the user)
  if (mode === 'off') {
    statsDrop(ctx, usr, ctx.nowMs ?? Date.now());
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
    threatDrop(ctx, usr, ctx.nowMs ?? Date.now());
  }
};
