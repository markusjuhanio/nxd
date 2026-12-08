// core/store/tables/lists.ts — the lists table: the blocklist catalog
// the fetcher maintains — its CREATE text, the row types and every
// helper that reads or writes it. url + category synced from
// LIST_SOURCES by lists-update, last_ok (epoch seconds as text, '0' =
// never fetched), name_count and last_error from the same run.
// check's readListSourcesStatus reads the same status columns, so
// writer and reader must change together.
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

export const listListSourceRows = (db: DatabaseSync): ListSourceRow[] => {
  return db
    .prepare(
      'SELECT url, category, last_ok, name_count, last_error FROM lists ' +
        'ORDER BY url',
    )
    .all()
    .map(parseListSourceRow);
};

// Replace the whole table: lists is rebuilt in one transaction and the
// status columns reset ('0', 0, '') until the next lists-update run.
// Test seeding uses it; production rows come from syncListSourceRows.
export const replaceListSourceRows = (
  db: DatabaseSync,
  rows: { category: ListCategory; url: string }[],
): void => {
  db.exec('DELETE FROM lists;');

  const insertListStatement = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const row of rows) {
    insertListStatement.run(row.url, row.category);
  }
};

// lists-update's catalog sync: after this call the table holds exactly
// the source catalog's url-to-category pairs. Missing urls are inserted
// with a fresh status, urls that left the catalog are deleted, a changed
// category is updated. Rows that stay keep last_ok/name_count/last_error.
export const syncListSourceRows = (
  db: DatabaseSync,
  sources: ReadonlyMap<string, ListCategory>,
): void => {
  const deleteListStatement = db.prepare('DELETE FROM lists WHERE url = ?');
  const updateListStatement = db.prepare(
    'UPDATE lists SET category = ? WHERE url = ?',
  );
  const have = new Set<string>();

  for (const row of listListSourceRows(db)) {
    const sourceCategory = sources.get(row.url);
    if (sourceCategory === undefined) {
      deleteListStatement.run(row.url);
    } else {
      have.add(row.url);
      if (sourceCategory !== row.category) {
        updateListStatement.run(sourceCategory, row.url);
      }
    }
  }

  const insertListStatement = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const [url, category] of sources) {
    if (!have.has(url)) {
      insertListStatement.run(url, category);
    }
  }
};

// One list's fetch outcome after a lists-update run.
export const updateListSourceStatus = (
  db: DatabaseSync,
  url: string,
  status: { lastError: string; lastOk: string; nameCount: number },
): void => {
  db.prepare(
    'UPDATE lists SET last_ok = ?, name_count = ?, last_error = ? WHERE url = ?',
  ).run(status.lastOk, status.nameCount, status.lastError, url);
};
