// core/store/tables/accounts.ts — the accounts table: its CREATE
// text, the AccountRow type and every helper that reads or writes it.
// Quota values stay exact text so '08' keeps its leading zero.
import type { DatabaseSync } from 'node:sqlite';

import { requireText } from '../guards.ts';

export const ACCOUNTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  contact TEXT NOT NULL,
  max_users TEXT NOT NULL,
  max_profiles TEXT NOT NULL,
  partner_id TEXT REFERENCES partners (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_id ON accounts (id);
`;

export interface AccountRow {
  contact: string; // email address
  id: string;
  maxProfiles: string;
  maxUsers: string;
  partnerId: string | null; // partners.id, null = a direct account
}

const parseAccountRow = (rawRow: Record<string, unknown>): AccountRow => {
  return {
    contact: requireText(rawRow.contact),
    id: requireText(rawRow.id),
    maxProfiles: requireText(rawRow.max_profiles),
    maxUsers: requireText(rawRow.max_users),
    partnerId:
      rawRow.partner_id === null ? null : requireText(rawRow.partner_id),
  };
};

export const listAccountRows = (db: DatabaseSync): AccountRow[] => {
  return db
    .prepare(
      'SELECT id, contact, max_users, max_profiles, partner_id ' +
        'FROM accounts ORDER BY seq',
    )
    .all()
    .map(parseAccountRow);
};

export const getAccountRow = (
  db: DatabaseSync,
  id: string,
): AccountRow | null => {
  const result = db
    .prepare(
      'SELECT id, contact, max_users, max_profiles, partner_id ' +
        'FROM accounts WHERE id = ?',
    )
    .get(id);
  return result === undefined ? null : parseAccountRow(result);
};

export const insertAccountRow = (db: DatabaseSync, row: AccountRow): void => {
  db.prepare(
    'INSERT INTO accounts (id, contact, max_users, max_profiles, partner_id) ' +
      'VALUES (?, ?, ?, ?, ?)',
  ).run(row.id, row.contact, row.maxUsers, row.maxProfiles, row.partnerId);
};

// Returns the affected row count so the caller can detect an account
// deleted between its pre-check and BEGIN IMMEDIATE.
export const setAccountQuotaRow = (
  db: DatabaseSync,
  id: string,
  maxUsers: string,
  maxProfiles: string,
): number => {
  const result = db
    .prepare('UPDATE accounts SET max_users = ?, max_profiles = ? WHERE id = ?')
    .run(maxUsers, maxProfiles, id);
  return Number(result.changes);
};

// Returns the affected row count so the caller can detect an account
// deleted between its pre-check and BEGIN IMMEDIATE.
export const setAccountPartnerRow = (
  db: DatabaseSync,
  id: string,
  partnerId: string | null,
): number => {
  const result = db
    .prepare('UPDATE accounts SET partner_id = ? WHERE id = ?')
    .run(partnerId, id);
  return Number(result.changes);
};

export const deleteAccountRow = (db: DatabaseSync, id: string): void => {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
};
