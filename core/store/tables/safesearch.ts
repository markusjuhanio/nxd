// core/store/tables/safesearch.ts — the safesearch table: its CREATE
// text, the SafesearchRow type and every helper that reads or writes
// it. The resolved SafeSearch addresses safesearch-update writes and
// buildConfigCdbEntries/getWhy read. The ips column is the
// comma-joined sorted address list exactly as written — the same
// string the `safe/<target>` cdb value carries.
import type { DatabaseSync } from 'node:sqlite';

import { requireText } from '../guards.ts';

export const SAFESEARCH_SCHEMA = `
CREATE TABLE IF NOT EXISTS safesearch (
  target TEXT PRIMARY KEY,
  ips TEXT NOT NULL
);
`;

export interface SafesearchRow {
  ips: string;
  target: string;
}

const parseSafesearchRow = (rawRow: Record<string, unknown>): SafesearchRow => {
  return { ips: requireText(rawRow.ips), target: requireText(rawRow.target) };
};

export const listSafesearchRows = (db: DatabaseSync): SafesearchRow[] => {
  return db
    .prepare('SELECT target, ips FROM safesearch ORDER BY target')
    .all()
    .map(parseSafesearchRow);
};

// Replace the whole table: the hourly refresh rewrites the resolved
// address set in one transaction, like replaceListSourceRows.
export const replaceSafesearchRows = (
  db: DatabaseSync,
  rows: SafesearchRow[],
): void => {
  db.exec('DELETE FROM safesearch;');

  const insertSafesearchStatement = db.prepare(
    'INSERT INTO safesearch (target, ips) VALUES (?, ?)',
  );
  for (const row of rows) {
    insertSafesearchStatement.run(row.target, row.ips);
  }
};
