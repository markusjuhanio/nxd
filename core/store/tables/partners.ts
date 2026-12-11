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

export const listPartnerRows = (database: DatabaseSync): PartnerRow[] => {
  return database
    .prepare('SELECT id, name, contact FROM partners ORDER BY id')
    .all()
    .map(parsePartnerRow);
};

export const getPartnerRow = (
  database: DatabaseSync,
  id: string,
): PartnerRow | null => {
  const result = database
    .prepare('SELECT id, name, contact FROM partners WHERE id = ?')
    .get(id);
  if (result === undefined) {
    return null;
  }
  return parsePartnerRow(result);
};

export const insertPartnerRow = (
  database: DatabaseSync,
  row: PartnerRow,
): void => {
  database
    .prepare('INSERT INTO partners (id, name, contact) VALUES (?, ?, ?)')
    .run(row.id, row.name, row.contact);
};

export const deletePartnerRow = (database: DatabaseSync, id: string): void => {
  database.prepare('DELETE FROM partners WHERE id = ?').run(id);
};
