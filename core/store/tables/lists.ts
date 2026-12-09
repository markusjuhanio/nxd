import type { DatabaseSync } from 'node:sqlite';

import { requireNumber, requireText } from '../guards.ts';

export const LISTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS lists (
  url TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  last_ok TEXT NOT NULL,
  name_count INTEGER NOT NULL,
  last_error TEXT NOT NULL
);
`;

export type ListCategory =
  | 'ads'
  | 'adult'
  | 'bypass'
  | 'dyndns'
  | 'gambling'
  | 'nosafesearch'
  | 'piracy'
  | 'threat';

export interface ListSourceRow {
  category: ListCategory;
  lastError: string;
  lastOk: string; // epoch seconds as text; '0' = never fetched ok
  nameCount: number;
  url: string;
}

const parseListSourceRow = (rawRow: Record<string, unknown>): ListSourceRow => {
  return {
    category: requireText(rawRow.category) as ListCategory,
    lastError: requireText(rawRow.last_error),
    lastOk: requireText(rawRow.last_ok),
    nameCount: requireNumber(rawRow.name_count),
    url: requireText(rawRow.url),
  };
};

export const listListSourceRows = (database: DatabaseSync): ListSourceRow[] => {
  return database
    .prepare(
      'SELECT url, category, last_ok, name_count, last_error FROM lists ' +
        'ORDER BY url',
    )
    .all()
    .map(parseListSourceRow);
};

// Replaces the whole table and resets status columns. Test seeding uses
// this; production rows come from syncListSourceRows.
export const replaceListSourceRows = (
  database: DatabaseSync,
  rows: { category: ListCategory; url: string }[],
): void => {
  database.exec('DELETE FROM lists;');

  const insertListStatement = database.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const row of rows) {
    insertListStatement.run(row.url, row.category);
  }
};

// Syncs the table to the source catalog. Rows that stay keep their status.
export const syncListSourceRows = (
  database: DatabaseSync,
  sources: ReadonlyMap<string, ListCategory>,
): void => {
  const deleteListStatement = database.prepare(
    'DELETE FROM lists WHERE url = ?',
  );
  const updateListStatement = database.prepare(
    'UPDATE lists SET category = ? WHERE url = ?',
  );
  const presentUrls = new Set<string>();

  for (const row of listListSourceRows(database)) {
    const sourceCategory = sources.get(row.url);
    if (sourceCategory === undefined) {
      deleteListStatement.run(row.url);
    } else {
      presentUrls.add(row.url);
      if (sourceCategory !== row.category) {
        updateListStatement.run(sourceCategory, row.url);
      }
    }
  }

  const insertListStatement = database.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const [url, category] of sources) {
    if (!presentUrls.has(url)) {
      insertListStatement.run(url, category);
    }
  }
};

// Updates one list's fetch outcome after a lists-update run.
export const updateListSourceStatus = (
  database: DatabaseSync,
  url: string,
  status: { lastError: string; lastOk: string; nameCount: number },
): void => {
  database
    .prepare(
      'UPDATE lists SET last_ok = ?, name_count = ?, last_error = ? WHERE url = ?',
    )
    .run(status.lastOk, status.nameCount, status.lastError, url);
};
