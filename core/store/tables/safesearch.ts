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

export const listSafesearchRows = (database: DatabaseSync): SafesearchRow[] => {
  return database
    .prepare('SELECT target, ips FROM safesearch ORDER BY target')
    .all()
    .map(parseSafesearchRow);
};

// Replaces the whole table when the hourly refresh rewrites the address set.
export const replaceSafesearchRows = (
  database: DatabaseSync,
  rows: SafesearchRow[],
): void => {
  database.exec('DELETE FROM safesearch;');

  const insertSafesearchStatement = database.prepare(
    'INSERT INTO safesearch (target, ips) VALUES (?, ?)',
  );
  for (const row of rows) {
    insertSafesearchStatement.run(row.target, row.ips);
  }
};
