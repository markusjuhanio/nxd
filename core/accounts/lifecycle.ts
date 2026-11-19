// core/accounts/lifecycle.ts — the account write side of the
// core/commands split (decision 2026-11-17, step 4), on the SQLite
// store since roadmap 2 b2-2: add account (row + shared 150 qps limit
// in one transaction), set user/profile quotas, delete account (row +
// limit + own groups). Every write goes through writeStore: BEGIN
// IMMEDIATE → audit → scoped publish. Typed: data out, NxdError /
// ExecError on failure, no io, no prompts, no exit codes.
import { randomBytes } from 'node:crypto';

import type { ServerContext } from '../runtime/context.ts';

import { ownDrop, ownHasGroups } from '../pihole/own-domains.ts';
import { reloadLists } from '../pihole/reload.ts';
import {
  bashTestInt,
  validAccountId,
  validName,
  validQps,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import {
  deleteAccountRow,
  deleteLimitRow,
  getAccountRow,
  insertAccountRow,
  listAccountRows,
  setAccountQuotaRow,
  setLimitRow,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { accountRowStats, accountUsers } from '../users/users.ts';
import { accountRow, accountRows } from './accounts.ts';

// add-account.sh:10 — ERE ^[^[:space:]"\\]+@[^[^:space:]"\\]+$; POSIX
// [[:space:]] ≈ JS \s for the admin-typed inputs this sees.
const CONTACT_RE = /^[^\s"\\]+@[^\s"\\]+$/;

export interface AddAccountResult {
  id: string;
}

// add-account.sh — the account row plus the shared 150 qps limit now
// commit in ONE writeStore transaction (they were two writes before);
// opts.onCreated fires after the commit+publish like the command's
// 'account created:' line.
export const addAccount = async (
  ctx: ServerContext,
  contact: string,
  opts?: { id?: string; onCreated?: (id: string) => void },
): Promise<AddAccountResult> => {
  // add-account.sh:11 — contact must be an email address
  if (!CONTACT_RE.test(contact)) {
    throw new NxdError('invalid', 'contact must be an email address');
  }
  // add-account.sh:16-21 — generate a+6hex until the id is unused
  // (od -An -N3 -tx1 /dev/urandom | tr -d → 3 bytes = 6 hex chars)
  const ids = new Set(accountRows(ctx).map((r) => r.id));
  let id = opts?.id ?? '';
  if (id === '') {
    do {
      id = `a${randomBytes(3).toString('hex')}`;
    } while (ids.has(id));
  }
  // add-account.sh:22-28 — validate, then duplicate id/contact checks
  // (inside BEGIN IMMEDIATE so a concurrent add cannot slip between)
  if (!validAccountId(id)) {
    throw new NxdError('invalid', 'invalid id: use a-z and 0-9, 2-16 chars');
  }
  await writeStore(
    ctx,
    (db) => {
      if (getAccountRow(db, id) !== null) {
        throw new NxdError('conflict', `account already exists: ${id}`);
      }
      if (listAccountRows(db).some((r) => r.contact === contact)) {
        throw new NxdError('conflict', 'contact already has an account');
      }
      // the bash row's defaults: max_users=5, max_profiles=20
      insertAccountRow(db, {
        contact,
        id,
        maxProfiles: '20',
        maxUsers: '5',
      });
      // add-account.sh:32 — the shared 150 qps account limit
      setLimitRow(db, `@${id}`, '150');
    },
    { audit: `add-account ${id}`, files: ['limits.lua'] },
  );
  opts?.onCreated?.(id);
  return { id };
};

// set-quota.sh — user/profile limits of an account; refuses limits below
// current usage. Strings kept verbatim so '08' is written and echoed.
// The command owns the usage check and prints the 'quota for' line.
export const setAccountQuota = async (
  ctx: ServerContext,
  acct: string,
  maxUsers: string,
  maxProfiles: string,
): Promise<void> => {
  // set-quota.sh:12-14 — name, then both numbers, then >= 1 (bash [ ]
  // decimal compares via bashTestInt; null = >int64 → same || branch)
  if (!validName(acct)) {
    throw new NxdError('invalid', 'account must be a-z0-9');
  }
  if (!validQps(maxUsers) || !validQps(maxProfiles)) {
    throw new NxdError('invalid', 'limits must be numbers');
  }
  const muN = bashTestInt(maxUsers);
  const mpN = bashTestInt(maxProfiles);
  if (muN === null || muN < 1n || mpN === null || mpN < 1n) {
    throw new NxdError('invalid', 'limits must be at least 1');
  }
  // set-quota.sh:15 — unknown account (the store read degrades like the
  // missing-file grep did: no row → not-found)
  if (accountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // set-quota.sh:16-17 — NU unique users / NP matching lines; on a
  // missing users.lua grep -c fails → NP='' → the -ge test errors → the
  // || branch fires with an empty count (bug-compatible).
  const usersText = readIfExists(ctx.usersLua);
  const stats = usersText === null ? null : accountRowStats(usersText, acct);
  const nu = stats?.users ?? 0;
  if (muN < BigInt(nu)) {
    throw new NxdError('limit', `account uses ${nu} users, limit too low`);
  }
  if (stats === null) {
    throw new NxdError('limit', 'account uses  profiles, limit too low');
  }
  const np = stats.profiles;
  if (mpN < BigInt(np)) {
    throw new NxdError('limit', `account uses ${np} profiles, limit too low`);
  }
  // set-quota.sh:20-21 — the row update; the in-transaction UPDATE
  // matching 0 rows means the account was deleted between the pre-check
  // and BEGIN IMMEDIATE → same 'unknown account' as deleteAccount's
  // re-check. Publishes nothing: quotas feed no generated file.
  await writeStore(
    ctx,
    (db) => {
      if (setAccountQuotaRow(db, acct, maxUsers, maxProfiles) === 0) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }
    },
    { audit: `set-quota ${acct} ${maxUsers} ${maxProfiles}`, files: [] },
  );
};

// del-account.sh — everything after the confirm (the command owns it,
// checks included: it runs the same name/existence/has-users checks
// before the prompt like today). Deletes the row, clears the shared
// rate limit and drops the account-level own-domain groups (aa_/ad_).
// The old tolerated ownDrop/reloadLists failure now propagates as
// ExecError — runMain maps it to the same child exit code; one stderr
// line is added on that path (plan Limits).
export const deleteAccount = async (
  ctx: ServerContext,
  acct: string,
): Promise<void> => {
  // del-account.sh:6-7 — valid_name ^[a-z0-9]+$
  if (!validName(acct)) {
    throw new NxdError('invalid', `invalid name: ${acct}`);
  }
  // del-account.sh:10 — unknown account (store read, missing store = no
  // row like the missing-file grep)
  if (accountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // del-account.sh:11-16 — users of the account: the command runs the
  // same check before the confirm; this re-check guards API callers
  const users = accountUsers(readIfExists(ctx.usersLua) ?? '', acct);
  if (users.length > 0) {
    throw new NxdError(
      'conflict',
      `account ${acct} still has users: ${users.map((u) => `${u} `).join('')}\n` +
        'delete them first with del-user.',
    );
  }
  // del-account.sh:19-20 — the row delete and the shared-limit clear
  // (rate-limit.sh "@ACCT" 0) commit in one transaction; the in-txn
  // re-check replaces the old fresh file re-read for the confirm window
  await writeStore(
    ctx,
    (db) => {
      if (getAccountRow(db, acct) === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }
      deleteAccountRow(db, acct);
      deleteLimitRow(db, `@${acct}`);
    },
    { audit: `del-account ${acct}`, files: ['limits.lua'] },
  );
  // del-account.sh:22-24 — drop the account-level own groups and reload
  // only when they exist; the try/catch → execCode is gone: ExecError
  // propagates and runMain maps it to the same child exit code
  const t = {
    acct,
    label: `@${acct}`,
    level: 'account' as const,
    prof: '',
    usr: '',
  };
  if (await ownHasGroups(ctx, t)) {
    await ownDrop(ctx, t);
    await reloadLists(ctx);
  }
};
