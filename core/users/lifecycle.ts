// core/users/lifecycle.ts — the user write side of the core/commands
// split (decision 2026-11-17, step 2): add user (account+name → one
// 'default' profile + optional limit), delete user (all profiles + limit
// + user-level own groups), set stats flag. Typed: data out, NxdError /
// ExecError on failure, no io, no prompts, no exit codes.
import type { ServerContext } from '../runtime/context.ts';

import { findAccount } from '../accounts/accounts.ts';
import { applyLimit } from '../dnsdist/limits.ts';
import { statsDrop } from '../dnsdist/stats.ts';
import { ownDrop, ownHasGroups } from '../pihole/own-domains.ts';
import { reloadLists } from '../pihole/reload.ts';
import {
  type AddedProfile,
  addProfile,
  deleteProfile,
} from '../profiles/lifecycle.ts';
import { bashTestInt, validQps, validUserName } from '../pure/validate.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import { atomicRewrite, readIfExists } from '../runtime/fsx.ts';
import {
  accountRowStats,
  parseUsersLua,
  resolveUser,
  setStatsFlag,
  userProfilePairs,
} from './users.ts';

export interface AddUserResult {
  added: AddedProfile;
  limit: string | null;
  user: string;
}

// add-user.sh — the account/name form's core: quota + duplicate checks,
// add-profile for the 'default' profile, then the optional rate limit.
// No output is captured: the decision keeps only the first four add
// lines on the command side, and an add-profile failure now propagates
// (the `| head -n 4` exit-code masking is gone).
export const addUser = async (
  ctx: ServerContext,
  acct: string,
  name: string,
  qps: string,
): Promise<AddUserResult> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // add-user.sh:14-17
  if (!validUserName(name)) {
    throw new NxdError(
      'invalid',
      'name: a-z and 0-9, start with a letter, max 16 chars',
    );
  }
  if (qps !== '' && !validQps(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }
  // :19-31 — account exists, user+profile quotas
  const acctRow = findAccount(accountsText, acct);
  if (acctRow === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const stats = accountRowStats(usersText, acct);
  const muN = bashTestInt(acctRow.maxUsers);
  if (muN === null || BigInt(stats.users) >= muN) {
    throw new NxdError(
      'limit',
      `user limit reached for ${acct} (${stats.users}/${acctRow.maxUsers})`,
    );
  }
  const mpN = bashTestInt(acctRow.maxProfiles);
  if (mpN === null || BigInt(stats.profiles) + 1n > mpN) {
    throw new NxdError(
      'limit',
      `profile limit reached for ${acct} (${stats.profiles}/${acctRow.maxProfiles})`,
    );
  }
  // :33-34 — duplicate full id
  const usr = `${acct}_${name}`;
  if (usersText.includes(`user="${usr}"`)) {
    throw new NxdError('conflict', `user already exists: ${usr}`);
  }
  // :36 — add-profile.sh "$USR" default "$ACCT" | head -n 4. The head
  // masked the exit code; now an add-profile failure propagates and
  // add-user stops before the limit.
  const added = await addProfile(ctx, usr, 'default', acct);
  // :39 — `qps ""` or "0" → no limit write (bash's
  // `[ "$QPS" -gt 0 ]` guard; a new user has no limit to remove)
  const qn = bashTestInt(qps);
  if (qn !== null && qn > 0n) {
    await applyLimit(ctx, usr, qps);
  }
  return { added, limit: qn !== null && qn > 0n ? qps : null, user: usr };
};

export interface DeleteUserResult {
  deleted: string[];
  stopped?: { cause: string; profile: string };
}

// del-user.sh — everything after the confirm (the command owns it): the
// profiles loop stops at the first failed delete and reports which one;
// the remaining cleanup (limit removal, user-level own groups) runs only
// after all profiles are gone. The tolerated failures of the old code
// now propagate (decision: del-user stops swallowing relevant errors).
export const deleteUser = async (
  ctx: ServerContext,
  usrArg: string,
  opts?: { onDeleted?: (prof: string) => void; profs?: string[] },
): Promise<DeleteUserResult> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // bash froze PROFS before `read` — the command passes the list it
  // printed in the prompt; API callers omit it and the list is derived
  const list =
    opts?.profs ??
    userProfilePairs(usersText)
      .filter(([u]) => u === usr)
      .map(([, p]) => p);
  if (list.length === 0) {
    throw new NxdError(
      'not-found',
      `user not found: ${usr} (use the full id, e.g. nxd_public)`,
    );
  }
  // del-user.sh:18-22 — for PROF in $PROFS: del-profile … || stop. Each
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
  // :24-27 — a leftover user limit is removed when all profiles went
  const limitsText = readIfExists(ctx.limitsLua);
  if (
    limitsText !== null &&
    limitsText.split('\n').some((l) => new RegExp(`^ *${usr} = `).test(l))
  ) {
    await applyLimit(ctx, usr, '0'); // was tolerated; now propagates
  }
  // :29-32 — LEVEL=user own domains: drop the level's groups and reload
  // only when they exist; was tolerated, now propagates like del-account
  const t = {
    acct: '',
    hasDomain: false,
    label: `${usr} (all profiles)`,
    level: 'user' as const,
    prof: '',
    usr,
  };
  if (await ownHasGroups(ctx, t)) {
    await ownDrop(ctx, t);
    await reloadLists(ctx);
  }
  return { deleted };
};

// set-stats.sh — stats=true|false flag for every row of one user; 'off'
// additionally drops the user's past stats rows. The command owns
// usage/resolve; the mode + existence order here matches :33-39.
export const setUserStats = (
  ctx: ServerContext,
  usrArg: string,
  mode: string,
): void => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // :33 — mode check BEFORE the row-existence check
  if (mode !== 'on' && mode !== 'off') {
    throw new NxdError('invalid', 'use on or off');
  }
  if (!usersText.includes(`user="${usr}"`)) {
    throw new NxdError('not-found', `user not found: ${usr}`);
  }
  // :13,15 — strip every stats=false, re-add when turning off
  atomicRewrite(ctx.usersLua, setStatsFlag(usersText, usr, mode === 'off'));
  // :17 — stats_drop on 'off' (all profiles of the user)
  if (mode === 'off') {
    statsDrop(ctx, usr, ctx.nowMs ?? Date.now());
  }
};
