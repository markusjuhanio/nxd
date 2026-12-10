// core/accounts/lifecycle.ts — the account write side on the SQLite
// store: add account (row + shared 150 qps limit in one transaction),
// set user/profile quotas, assign the partner, delete account (row + limit +
// own-domain rows). every write goes through writeStore: BEGIN
// IMMEDIATE → audit → scoped publish. typed: data out, NxdError /
// ExecError on failure, no io, no prompts, no exit codes.
import { randomBytes } from 'node:crypto';

import type { ServerContext } from '../runtime/context.ts';

import {
  CONTACT_PATTERN,
  CONTROL_CHARACTERS_PATTERN,
  isValidAccountId,
  isValidPartnerId,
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
  setAccountPartnerRow,
  setAccountQuotaRow,
} from '../store/tables/accounts.ts';
import { deleteLimitRow, setLimitRow } from '../store/tables/limits.ts';
import { deleteOwnDomainRows } from '../store/tables/own-domains.ts';
import { getPartnerRow } from '../store/tables/partners.ts';
import { readAccountUserNames, readProfiles } from '../users/users.ts';
import {
  countProfilesAndUsers,
  readAccountRow,
  readAccountRows,
} from './accounts.ts';

export interface AddAccountResult {
  id: string;
}

// adds an account: the row and the shared 150 qps limit commit in one
// transaction. onCreated fires after the commit, when the account
// exists. the contact email may repeat only between accounts of the
// same partner — a direct account (partnerId null) shares with
// nobody.
export const addAccount = async (
  ctx: ServerContext,
  contact: string,
  opts?: {
    id?: string;
    onCreated?: (id: string) => void;
    partnerId?: string | null;
  },
): Promise<AddAccountResult> => {
  if (
    !CONTACT_PATTERN.test(contact) ||
    CONTROL_CHARACTERS_PATTERN.test(contact)
  ) {
    throw new NxdError('invalid', 'contact must be an email address');
  }

  const partnerId = opts?.partnerId ?? null;
  if (partnerId !== null && !isValidPartnerId(partnerId)) {
    throw new NxdError(
      'invalid',
      'invalid partner: use a-z and 0-9, 2-16 chars',
    );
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
    (database) => {
      if (getAccountRow(database, id) !== null) {
        throw new NxdError('conflict', `account already exists: ${id}`);
      }
      if (partnerId !== null && getPartnerRow(database, partnerId) === null) {
        throw new NxdError('not-found', `unknown partner: ${partnerId}`);
      }
      const sameContact = listAccountRows(database).filter(
        (accountRow) => accountRow.contact === contact,
      );
      let contactTaken: boolean;
      if (partnerId === null) {
        contactTaken = sameContact.length > 0;
      } else {
        contactTaken = sameContact.some(
          (accountRow) => accountRow.partnerId !== partnerId,
        );
      }
      if (contactTaken) {
        throw new NxdError('conflict', 'contact already has an account');
      }

      insertAccountRow(database, {
        contact,
        id,
        maxProfiles: '20',
        maxUsers: '5',
        partnerId,
      });
      setLimitRow(database, { acct: id, scope: 'account', user: '' }, '150');
    },
    { audit: `add-account ${id}` },
  );

  opts?.onCreated?.(id);
  return { id };
};

// assigns an account to a partner, or back to direct with null. the
// contact invariant holds on both sides: every other account sharing
// this contact must end with the same partner_id, so a partner's
// shared email cannot leak onto a direct account and two partners
// cannot end up sharing one email.
export const setAccountPartner = async (
  ctx: ServerContext,
  accountId: string,
  partnerId: string | null,
): Promise<void> => {
  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }
  if (partnerId !== null && !isValidPartnerId(partnerId)) {
    throw new NxdError(
      'invalid',
      'invalid partner: use a-z and 0-9, 2-16 chars',
    );
  }

  // a missing store reads as no row, so it fails here as unknown too
  if (readAccountRow(ctx, accountId) === null) {
    throw new NxdError('not-found', `unknown account: ${accountId}`);
  }

  await writeStore(
    ctx,
    (database) => {
      const row = getAccountRow(database, accountId);
      if (row === null) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }
      if (partnerId !== null && getPartnerRow(database, partnerId) === null) {
        throw new NxdError('not-found', `unknown partner: ${partnerId}`);
      }

      const sharedElsewhere = listAccountRows(database).some(
        (accountRow) =>
          accountRow.id !== accountId &&
          accountRow.contact === row.contact &&
          accountRow.partnerId !== partnerId,
      );
      if (sharedElsewhere) {
        throw new NxdError(
          'conflict',
          'contact is shared with accounts under a different partner',
        );
      }

      if (setAccountPartnerRow(database, accountId, partnerId) === 0) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }
    },
    { audit: `set-partner ${accountId} ${partnerId ?? 'direct'}` },
  );
};

// sets an account's user/profile limits. refuses limits below current
// usage. values stay strings, so '08' is written and echoed as given.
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
  // check above — fail the same way. quotas feed no generated file,
  // so nothing is published.
  await writeStore(
    ctx,
    (database) => {
      if (
        setAccountQuotaRow(database, accountId, maxUsers, maxProfiles) === 0
      ) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }
    },
    { audit: `set-quota ${accountId} ${maxUsers} ${maxProfiles}` },
  );
};

// deletes an account: the row, the shared rate limit and the
// account-level own-domain rows, in one transaction. the command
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
      `account ${accountId} still has users: ${users.join(' ') + ' '}\n` +
        'delete them first with del-user.',
    );
  }

  // the in-transaction re-check covers a delete between the confirm
  // and here
  await writeStore(
    ctx,
    (database) => {
      if (getAccountRow(database, accountId) === null) {
        throw new NxdError('not-found', `unknown account: ${accountId}`);
      }

      deleteAccountRow(database, accountId);
      deleteLimitRow(database, { acct: accountId, scope: 'account', user: '' });
      deleteOwnDomainRows(database, {
        acct: accountId,
        level: 'account',
        profile: '',
        user: '',
      });
    },
    { audit: `del-account ${accountId}` },
  );
};
