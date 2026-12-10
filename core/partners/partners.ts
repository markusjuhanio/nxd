// core/partners/partners.ts — partner reads from the SQLite store:
// the partner rows plus the ids of the accounts linked to each.
import type { ServerContext } from '../runtime/context.ts';
import type { AccountRow } from '../store/tables/accounts.ts';
import type { PartnerRow } from '../store/tables/partners.ts';

import { readAccountRows } from '../accounts/accounts.ts';
import { isValidPartnerId } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { getPartnerRow, listPartnerRows } from '../store/tables/partners.ts';

export interface PartnerSummary {
  accounts: string[]; // member account ids, in store order
  contact: string;
  id: string;
  name: string;
}

const toSummary = (
  partnerRow: PartnerRow,
  accountRows: readonly AccountRow[],
): PartnerSummary => {
  return {
    accounts: accountRows
      .filter((accountRow) => accountRow.partnerId === partnerRow.id)
      .map((accountRow) => accountRow.id),
    contact: partnerRow.contact,
    id: partnerRow.id,
    name: partnerRow.name,
  };
};

// data for show-partners: one summary per partner row, partners in id
// order, member accounts in store order. a partner with no accounts
// yet lists an empty accounts array.
export const listPartners = (ctx: ServerContext): PartnerSummary[] => {
  const partners = readStore(ctx.dataDb, listPartnerRows) ?? [];
  const accounts = readAccountRows(ctx);
  return partners.map((partnerRow) => toSummary(partnerRow, accounts));
};

// data for one partner. throws 'invalid' for a bad id shape and
// 'not-found' for an unknown partner.
export const getPartner = (
  ctx: ServerContext,
  partnerId: string,
): PartnerSummary => {
  if (!isValidPartnerId(partnerId)) {
    throw new NxdError(
      'invalid',
      'invalid partner: use a-z and 0-9, 2-16 chars',
    );
  }

  const row = readStore(ctx.dataDb, (database) =>
    getPartnerRow(database, partnerId),
  );
  if (row === null) {
    throw new NxdError('not-found', `unknown partner: ${partnerId}`);
  }

  return toSummary(row, readAccountRows(ctx));
};
