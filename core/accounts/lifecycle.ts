// core/accounts/lifecycle.ts — the account write side on the SQLite
// store: add account (row + shared 150 qps limit in one transaction),
// set user/profile quotas, delete account (row + limit + own-domain
// rows). Every write goes through writeStore: BEGIN IMMEDIATE → audit
// → scoped publish. Typed: data out, NxdError / ExecError on failure,
// no io, no prompts, no exit codes.
import { randomBytes } from 'node:crypto';

import type { ServerContext } from '../runtime/context.ts';

import {
  parseInt64,
  validAccountId,
  validName,
  validQps,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  deleteAccountRow,
  deleteLimitRow,
  deleteOwnDomainRows,
  getAccountRow,
  insertAccountRow,
  listAccountRows,
  setAccountQuotaRow,
  setLimitRow,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { storeAccountUsers, storeProfiles } from '../users/users.ts';
import { accountRow, accountRows, accountRowStats } from './accounts.ts';

// contact shape: non-space, non-quote, non-backslash chars on both
// sides of @; JS \s covers the whitespace these admin-typed inputs see.
const CONTACT_RE = /^[^\s"\\]+@[^\s"\\]+$/;
// C0 controls + DEL — written as a negated class (printable ASCII and
// the non-ASCII range stay allowed) to keep no-control-regex quiet;
// \s alone misses e.g. an ESC byte.
const CTL_RE = /[^\x20-\x7e\u0080-\uffff]/;

export interface AddAccountResult {
  id: string;
}

// add-account — the account row plus the shared 150 qps limit commit
// in one writeStore transaction; opts.onCreated fires after the
// commit+publish, matching where the command prints 'account created:'.
export const addAccount = async (
  ctx: ServerContext,
  contact: string,
  opts?: { id?: string; onCreated?: (id: string) => void },
): Promise<AddAccountResult> => {
  // contact must be an email address
  if (!CONTACT_RE.test(contact) || CTL_RE.test(contact)) {
    throw new NxdError('invalid', 'contact must be an email address');
  }
  // generate a+6hex until the id is unused
  const ids = new Set(accountRows(ctx).map((r) => r.id));
  let id = opts?.id ?? '';
  if (id === '') {
    do {
      id = `a${randomBytes(3).toString('hex')}`;
    } while (ids.has(id));
  }
  // validate, then duplicate id/contact checks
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
      // new-account defaults: max_users=5, max_profiles=20
      insertAccountRow(db, {
        contact,
        id,
        maxProfiles: '20',
        maxUsers: '5',
      });
      // the shared 150 qps account limit
      setLimitRow(db, `@${id}`, '150');
    },
    { audit: `add-account ${id}` },
  );
  opts?.onCreated?.(id);
  return { id };
};

// set-quota — user/profile limits of an account; refuses limits below
// current usage. Strings kept verbatim so '08' is written and echoed.
// The command owns the usage check and prints the 'quota for' line.
export const setAccountQuota = async (
  ctx: ServerContext,
  acct: string,
  maxUsers: string,
  maxProfiles: string,
): Promise<void> => {
  // name, then both numbers, then >= 1 (decimal compares via
  // parseInt64; null = >int64 → same || branch)
  if (!validName(acct)) {
    throw new NxdError('invalid', 'account must be a-z0-9');
  }
  if (!validQps(maxUsers) || !validQps(maxProfiles)) {
    throw new NxdError('invalid', 'limits must be numbers');
  }
  const muN = parseInt64(maxUsers);
  const mpN = parseInt64(maxProfiles);
  if (muN === null || muN < 1n || mpN === null || mpN < 1n) {
    throw new NxdError('invalid', 'limits must be at least 1');
  }
  // unknown account: a missing store degrades to no row → not-found
  if (accountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // current usage from the store's profile rows; a missing store
  // already failed at the accountRow check above, so stats is never
  // null.
  const stats = accountRowStats(storeProfiles(ctx), acct);
  const nu = stats.users;
  if (muN < BigInt(nu)) {
    throw new NxdError('limit', `account uses ${nu} users, limit too low`);
  }
  const np = stats.profiles;
  if (mpN < BigInt(np)) {
    throw new NxdError('limit', `account uses ${np} profiles, limit too low`);
  }
  // the row update; the in-transaction UPDATE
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
    { audit: `set-quota ${acct} ${maxUsers} ${maxProfiles}` },
  );
};

// del-account — everything after the confirm (the command owns it,
// checks included: it runs the same name/existence/has-users checks
// before the prompt). Deletes the row, clears the shared rate limit
// and drops the account-level own-domain rows unconditionally.
export const deleteAccount = async (
  ctx: ServerContext,
  acct: string,
): Promise<void> => {
  // valid account name ^[a-z0-9]+$
  if (!validName(acct)) {
    throw new NxdError('invalid', `invalid name: ${acct}`);
  }
  // unknown account: a missing store degrades to no row → not-found
  if (accountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  // users of the account: the command runs the
  // same check before the confirm; this re-check guards API callers
  const users = storeAccountUsers(ctx, acct);
  if (users.length > 0) {
    // the message keeps the bash shape: a space after every user
    // name, then the line break before "delete them first"
    throw new NxdError(
      'conflict',
      `account ${acct} still has users: ${users.map((u) => `${u} `).join('')}\n` +
        'delete them first with del-user.',
    );
  }
  // the row delete, the shared-limit clear
  // (rate-limit "@ACCT" 0) and the account-level own-domain rows commit
  // in one transaction; the in-transaction re-check covers deletion in
  // the confirm window
  await writeStore(
    ctx,
    (db) => {
      if (getAccountRow(db, acct) === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }
      deleteAccountRow(db, acct);
      deleteLimitRow(db, `@${acct}`);
      deleteOwnDomainRows(db, 'account', acct);
    },
    { audit: `del-account ${acct}` },
  );
};
