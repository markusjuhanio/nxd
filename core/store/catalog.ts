// core/store/catalog.ts — the catalog table helpers: lists,
// safesearch, scan_entries. The row types and the store engine
// (openStore/runStoreTransaction/readStore/snapshotStore) live in db.ts; the
// entity tables' helpers in entities.ts.
import type { DatabaseSync } from 'node:sqlite';

import {
  type ListCategory,
  type ListSourceRow,
  requireNumber,
  requireText,
  type SafesearchRow,
  type ScanEntryRow,
  type ScanEntrySource,
  type ScanEntryState,
} from './db.ts';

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

const parseSafesearchRow = (rawRow: Record<string, unknown>): SafesearchRow => {
  return { ips: requireText(rawRow.ips), target: requireText(rawRow.target) };
};

// safesearch table helpers: the resolved SafeSearch
// addresses safesearch-update writes and buildConfigCdbEntries/getWhy read.
// The ips column is the comma-joined sorted address list exactly as
// written — the same string the `safe/<target>` cdb value carries.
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

const parseScanEntryRow = (rawRow: Record<string, unknown>): ScanEntryRow => {
  return {
    brandKey: requireText(rawRow.brand_key),
    expiresMs: requireNumber(rawRow.expires_ms),
    firstSeenMs: requireNumber(rawRow.first_seen_ms),
    host: requireText(rawRow.host),
    sessionId: requireText(rawRow.session_id),
    source: requireText(rawRow.source) as ScanEntrySource,
    state: requireText(rawRow.state) as ScanEntryState,
    validatedMs: requireNumber(rawRow.validated_ms),
  };
};

const SCAN_ENTRY_SELECT =
  'SELECT host, brand_key, state, source, first_seen_ms, validated_ms, ' +
  'expires_ms, session_id FROM scan_entries';

export const listScanEntryRows = (db: DatabaseSync): ScanEntryRow[] => {
  return db
    .prepare(`${SCAN_ENTRY_SELECT} ORDER BY host`)
    .all()
    .map(parseScanEntryRow);
};

// Read for the bundle generator: only rows that may block right now.
export const listActiveScanEntryRows = (
  db: DatabaseSync,
  nowMs: number,
): ScanEntryRow[] => {
  return db
    .prepare(
      `${SCAN_ENTRY_SELECT} WHERE state = 'active' AND expires_ms > ? ` +
        'ORDER BY host',
    )
    .all(nowMs)
    .map(parseScanEntryRow);
};

// Add or extend: a fresh validation always sets state='active' with
// the new expiry; first_seen_ms survives a re-add (ON CONFLICT keeps
// the original sighting, like a first report).
export const insertOrUpdateScanEntryRow = (
  db: DatabaseSync,
  row: ScanEntryRow,
): void => {
  db.prepare(
    'INSERT INTO scan_entries (host, brand_key, state, source, ' +
      'first_seen_ms, validated_ms, expires_ms, session_id) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(host) DO UPDATE SET brand_key = excluded.brand_key, ' +
      "state = 'active', source = excluded.source, " +
      'validated_ms = excluded.validated_ms, expires_ms = excluded.expires_ms, ' +
      'session_id = excluded.session_id',
  ).run(
    row.host,
    row.brandKey,
    row.state,
    row.source,
    row.firstSeenMs,
    row.validatedMs,
    row.expiresMs,
    row.sessionId,
  );
};

// Returns the affected row count (0 = no live entry to close).
export const closeScanEntryRow = (db: DatabaseSync, host: string): number => {
  const result = db
    .prepare(
      "UPDATE scan_entries SET state = 'closed' WHERE host = ? " +
        "AND state != 'closed'",
    )
    .run(host);
  return Number(result.changes);
};

// The sweep's write: active rows past expiry become 'expired'.
// Returns how many rows changed.
export const markScanEntryRowsExpired = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const result = db
    .prepare(
      "UPDATE scan_entries SET state = 'expired' WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .run(nowMs);
  return Number(result.changes);
};

// The sweep's quick check: how many active rows are already past expiry.
export const countScanEntriesPastExpiry = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const result = db
    .prepare(
      "SELECT count(*) AS n FROM scan_entries WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .get(nowMs);
  return requireNumber((result as Record<string, unknown> | undefined)?.n);
};
