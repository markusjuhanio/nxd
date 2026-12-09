// core/store/tables/partners.ts — the partners table: its CREATE
// text, the PartnerRow type and every helper that reads or writes it.
// A partner is an IT company that can own several customer accounts;
// accounts.partner_id links them (NULL = a direct account).
import type { DatabaseSync } from 'node:sqlite';

import { requireText } from '../guards.ts';

export const PARTNERS_SCHEMA = `
CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL
);
`;

export interface PartnerRow {
  contact: string; // email address
  id: string;
  name: string;
}

const parsePartnerRow = (rawRow: Record<string, unknown>): PartnerRow => {
  return {
    contact: requireText(rawRow.contact),
    id: requireText(rawRow.id),
    name: requireText(rawRow.name),
  };
};

export const listPartnerRows = (db: DatabaseSync): PartnerRow[] => {
  return db
    .prepare('SELECT id, name, contact FROM partners ORDER BY id')
    .all()
    .map(parsePartnerRow);
};

export const getPartnerRow = (
  db: DatabaseSync,
  id: string,
): PartnerRow | null => {
  const result = db
    .prepare('SELECT id, name, contact FROM partners WHERE id = ?')
    .get(id);
  return result === undefined ? null : parsePartnerRow(result);
};

export const insertPartnerRow = (db: DatabaseSync, row: PartnerRow): void => {
  db.prepare('INSERT INTO partners (id, name, contact) VALUES (?, ?, ?)').run(
    row.id,
    row.name,
    row.contact,
  );
};

export const deletePartnerRow = (db: DatabaseSync, id: string): void => {
  db.prepare('DELETE FROM partners WHERE id = ?').run(id);
};
