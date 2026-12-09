// core/partners/lifecycle.ts — the partner write side on the SQLite
// store: add partner, delete partner (refused while accounts are
// still linked). Every write goes through writeStore — BEGIN
// IMMEDIATE → audit → scoped publish; typed data out, NxdError /
// ExecError on failure, no io, no prompts, no exit codes.
import type { ServerContext } from '../runtime/context.ts';

import {
  CONTACT_PATTERN,
  CONTROL_CHARACTERS_PATTERN,
  isValidPartnerId,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { writeStore } from '../store/publish.ts';
import { listAccountRows } from '../store/tables/accounts.ts';
import {
  deletePartnerRow,
  getPartnerRow,
  insertPartnerRow,
} from '../store/tables/partners.ts';

// The display name is free text: non-empty, at most 200 characters,
// no control characters.
const isValidPartnerName = (name: string): boolean => {
  return (
    name !== '' && name.length <= 200 && !CONTROL_CHARACTERS_PATTERN.test(name)
  );
};

export interface AddPartnerResult {
  id: string;
}

// Adds a partner: the row commits in one transaction. 'direct' is
// reserved — it is the set-partner unassign keyword.
export const addPartner = async (
  ctx: ServerContext,
  id: string,
  name: string,
  contact: string,
): Promise<AddPartnerResult> => {
  if (!isValidPartnerId(id)) {
    throw new NxdError('invalid', 'invalid id: use a-z and 0-9, 2-16 chars');
  }
  if (id === 'direct') {
    throw new NxdError('invalid', '"direct" is reserved');
  }
  if (!isValidPartnerName(name)) {
    throw new NxdError(
      'invalid',
      'name must be 1-200 characters without control characters',
    );
  }
  if (
    !CONTACT_PATTERN.test(contact) ||
    CONTROL_CHARACTERS_PATTERN.test(contact)
  ) {
    throw new NxdError('invalid', 'contact must be an email address');
  }

  await writeStore(
    ctx,
    (db) => {
      if (getPartnerRow(db, id) !== null) {
        throw new NxdError('conflict', `partner already exists: ${id}`);
      }
      insertPartnerRow(db, { contact, id, name });
    },
    { audit: `add-partner ${id}` },
  );

  return { id };
};

// Deletes a partner. Refuses while any account still links to it —
// the member ids go into the message so the owner knows what to
// reassign or delete first.
export const deletePartner = async (
  ctx: ServerContext,
  partnerId: string,
): Promise<void> => {
  if (!isValidPartnerId(partnerId)) {
    throw new NxdError(
      'invalid',
      'invalid partner: use a-z and 0-9, 2-16 chars',
    );
  }

  await writeStore(
    ctx,
    (db) => {
      if (getPartnerRow(db, partnerId) === null) {
        throw new NxdError('not-found', `unknown partner: ${partnerId}`);
      }

      const memberIds = listAccountRows(db)
        .filter((accountRow) => accountRow.partnerId === partnerId)
        .map((accountRow) => accountRow.id);
      if (memberIds.length > 0) {
        throw new NxdError(
          'conflict',
          `partner ${partnerId} still has accounts: ${memberIds.join(' ')}\n` +
            'reassign or delete them first with set-partner / del-account.',
        );
      }

      deletePartnerRow(db, partnerId);
    },
    { audit: `del-partner ${partnerId}` },
  );
};
