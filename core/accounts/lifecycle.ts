// core/accounts/lifecycle.ts — the account write side on the SQLite
// store: add account (row + shared 150 qps limit in one transaction),
// set user/profile quotas, delete account (row + limit + own-domain
// rows). Every write goes through writeStore: BEGIN IMMEDIATE → audit
// → scoped publish. Typed: data out, NxdError / ExecError on failure,
// no io, no prompts, no exit codes.
import { randomBytes } from 'node:crypto';

import type { ServerContext } from '../runtime/context.ts';

import {
  isValidAccountId,
  isValidQpsLimit,
  parseInt64,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { writeStore } from '../store/publish.ts';
import {
  deleteAccountRow,
  getAccountRow,
  insertAccountRow,
  listAccountRows,
  setAccountQuotaRow,
} from '../store/tables/accounts.ts';
import { deleteLimitRow, setLimitRow } from '../store/tables/limits.ts';
import { deleteOwnDomainRows } from '../store/tables/own-domains.ts';
import { readAccountUserNames, readProfiles } from '../users/users.ts';
import {
  countProfilesAndUsers,
  readAccountRow,
  readAccountRows,
} from './accounts.ts';

// contact shape: simple email — no spaces, quotes or backslashes on
// either side of the @.
const CONTACT_PATTERN = /^[^\s"\\]+@[^\s"\\]+$/;
// control characters (C0 controls and DEL). \s alone misses bytes
// like ESC.
const CONTROL_CHARACTERS_PATTERN = /[^\x20-\x7e\u0080-\uffff]/;

export interface AddAccountResult {
  id: string;
}

// Adds an account: the row and the shared 150 qps limit commit in one
// transaction. onCreated fires after the commit, when the account
// exists.
export const addAccount = async (
  ctx: ServerContext,
  contact: string,
  opts?: { id?: string; onCreated?: (id: string) => void },
): Promise<AddAccountResult> => {
  if (
    !CONTACT_PATTERN.test(contact) ||
    CONTROL_CHARACTERS_PATTERN.test(contact)
  ) {
    throw new NxdError('invalid', 'contact must be an email address');
  }

  // no id given: generate a random one until it is unused
  const ids = new Set(readAccountRows(ctx).map((accountRow) => accountRow.id));
  let id = opts?.id ?? '';
  if (id === '') {
    do {
      id = `a${randomBytes(3).toString('hex')}`;
    } while (ids.has(id));
  }

  if (!isValidAccountId(id)) {
    throw new NxdError('invalid', 'invalid id: use a-z and 0-9, 2-16 chars');
  }

  // the duplicate checks run inside the transaction so a concurrent
  // add cannot slip in between them and the insert
  await writeStore(
    ctx,
    (db) => {
      if (getAccountRow(db, id) !== null) {
        throw new NxdError('conflict', `account already exists: ${id}`);
      }
      if (
        listAccountRows(db).some((accountRow) => accountRow.contact === contact)
      ) {
        throw new NxdError('conflict', 'contact already has an account');
      }

      insertAccountRow(db, {
        contact,
        id,
        maxProfiles: '20',
        maxUsers: '5',
      });
      setLimitRow(db, { acct: id, scope: 'account', user: '' }, '150');
    },
    { audit: `add-account ${id}` },
  );

  opts?.onCreated?.(id);
  return { id };
};

// Sets an account's user/profile limits. Refuses limits below current
// usage. Values stay strings, so '08' is written and echoed as given.
export const setAccountQuota = async (
  ctx: ServerContext,
  accountId: string,
  maxUsers: string,
  maxProfiles: string,
): Promise<void> => {
  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  if (!isValidQpsLimit(maxUsers) || !isValidQpsLimit(maxProfiles)) {
    throw new NxdError('invalid', 'limits must be numbers');
  }

  // parseInt64 is null when the number does not fit int64; it fails
  // the same check
  const parsedMaxUsers = parseInt64(maxUsers);
  const parsedMaxProfiles = parseInt64(maxProfiles);
  if (
    parsedMaxUsers === null ||
    parsedMaxUsers < 1n ||
    parsedMaxProfiles === null ||
    parsedMaxProfiles < 1n
  ) {
    throw new NxdError('invalid', 'limits must be at least 1');
  }

  // a missing store reads as no row, so it fails here as unknown too
  if (readAccountRow(ctx, accountId) === null) {
    throw new NxdError('not-found', `unknown account: ${accountId}`);
  }

  // current usage; a missing store already failed at the check above
  const stats = countProfilesAndUsers(readProfiles(ctx), accountId);
  const userCount = stats.users;
  if (parsedMaxUsers < BigInt(userCount)) {
    throw new NxdError(
      'limit',
      `account uses ${userCount} users, limit too low`,
    );
  }

  const profileCount = stats.profiles;
  if (parsedMaxProfiles < BigInt(profileCount)) {
    throw new NxdError(
      'limit',
      `account uses ${profileCount} profiles, limit too low`,
    );
  }

  // if the update matches 0 rows, the account was deleted after the
  // check above — fail the same way. Quotas feed no generated file,
  // so nothing is published.
  await writeStore(
    ctx,
    (db) => {
      if (setAccountQuotaRow(db, accountId, maxUsers, maxProfiles) === 0) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }
    },
    { audit: `set-quota ${accountId} ${maxUsers} ${maxProfiles}` },
  );
};

// Deletes an account: the row, the shared rate limit and the
// account-level own-domain rows, in one transaction. The command
// layer owns the confirm prompt and runs the same checks before it;
// this function re-checks so other callers are safe too.
export const deleteAccount = async (
  ctx: ServerContext,
  accountId: string,
): Promise<void> => {
  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  // a missing store reads as no row, so it fails here as unknown too
  if (readAccountRow(ctx, accountId) === null) {
    throw new NxdError('not-found', `unknown account: ${accountId}`);
  }

  const users = readAccountUserNames(ctx, accountId);
  if (users.length > 0) {
    // message format: a space after every user name, then a line
    // break before "delete them first"
    throw new NxdError(
      'conflict',
      `account ${accountId} still has users: ${users.map((userName) => `${userName} `).join('')}\n` +
        'delete them first with del-user.',
    );
  }

  // the in-transaction re-check covers a delete between the confirm
  // and here
  await writeStore(
    ctx,
    (db) => {
      if (getAccountRow(db, accountId) === null) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }

      deleteAccountRow(db, accountId);
      deleteLimitRow(db, { acct: accountId, scope: 'account', user: '' });
      deleteOwnDomainRows(db, {
        acct: accountId,
        level: 'account',
        profile: '',
        user: '',
      });
    },
    { audit: `del-account ${accountId}` },
  );
};
