// core/store/catalog.ts — the catalog table helpers: lists,
// safesearch, scan_entries. The row types and the store engine
// (openStore/withStore/readStore/snapshotStore) live in db.ts; the
// entity tables' helpers in entities.ts.
import type { DatabaseSync } from 'node:sqlite';

import {
  type ListCategory,
  type ListRow,
  num,
  type SafesearchRow,
  type ScanEntryRow,
  type ScanEntrySource,
  type ScanEntryState,
  txt,
} from './db.ts';

const listRowOf = (r: Record<string, unknown>): ListRow => {
  return {
    category: txt(r.category) as ListCategory,
    lastError: txt(r.last_error),
    lastOk: txt(r.last_ok),
    nameCount: num(r.name_count),
    url: txt(r.url),
  };
};

export const listListRows = (db: DatabaseSync): ListRow[] => {
  return db
    .prepare(
      'SELECT url, category, last_ok, name_count, last_error FROM lists ' +
        'ORDER BY url',
    )
    .all()
    .map(listRowOf);
};

// Replace the whole table: lists is rebuilt in one transaction and the
// status columns reset ('0', 0, '') until the next lists-update run.
// Test seeding uses it; production rows come from syncListRows.
export const replaceListRows = (
  db: DatabaseSync,
  rows: { category: ListCategory; url: string }[],
): void => {
  db.exec('DELETE FROM lists;');

  const ins = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const row of rows) {
    ins.run(row.url, row.category);
  }
};

// lists-update's catalog sync: after this call the table holds exactly
// the source catalog's url-to-category pairs. Missing urls are inserted
// with a fresh status, urls that left the catalog are deleted, a changed
// category is updated. Rows that stay keep last_ok/name_count/last_error.
export const syncListRows = (
  db: DatabaseSync,
  sources: ReadonlyMap<string, ListCategory>,
): void => {
  const del = db.prepare('DELETE FROM lists WHERE url = ?');
  const upd = db.prepare('UPDATE lists SET category = ? WHERE url = ?');
  const have = new Set<string>();

  for (const r of listListRows(db)) {
    const cat = sources.get(r.url);
    if (cat === undefined) {
      del.run(r.url);
    } else {
      have.add(r.url);
      if (cat !== r.category) {
        upd.run(cat, r.url);
      }
    }
  }

  const ins = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const [url, category] of sources) {
    if (!have.has(url)) {
      ins.run(url, category);
    }
  }
};

// One list's fetch outcome after a lists-update run.
export const setListStatus = (
  db: DatabaseSync,
  url: string,
  st: { lastError: string; lastOk: string; nameCount: number },
): void => {
  db.prepare(
    'UPDATE lists SET last_ok = ?, name_count = ?, last_error = ? WHERE url = ?',
  ).run(st.lastOk, st.nameCount, st.lastError, url);
};

const safesearchRowOf = (r: Record<string, unknown>): SafesearchRow => {
  return { ips: txt(r.ips), target: txt(r.target) };
};

// safesearch table helpers: the resolved SafeSearch
// addresses safesearch-update writes and configCdbEntries/getWhy read.
// The ips column is the comma-joined sorted address list exactly as
// written — the same string the `safe/<target>` cdb value carries.
export const listSafesearchRows = (db: DatabaseSync): SafesearchRow[] => {
  return db
    .prepare('SELECT target, ips FROM safesearch ORDER BY target')
    .all()
    .map(safesearchRowOf);
};

// Replace the whole table: the hourly refresh rewrites the resolved
// address set in one transaction, like replaceListRows.
export const replaceSafesearchRows = (
  db: DatabaseSync,
  rows: SafesearchRow[],
): void => {
  db.exec('DELETE FROM safesearch;');

  const ins = db.prepare('INSERT INTO safesearch (target, ips) VALUES (?, ?)');
  for (const row of rows) {
    ins.run(row.target, row.ips);
  }
};

const scanEntryRowOf = (r: Record<string, unknown>): ScanEntryRow => {
  return {
    brandKey: txt(r.brand_key),
    expiresMs: num(r.expires_ms),
    firstSeenMs: num(r.first_seen_ms),
    host: txt(r.host),
    sessionId: txt(r.session_id),
    source: txt(r.source) as ScanEntrySource,
    state: txt(r.state) as ScanEntryState,
    validatedMs: num(r.validated_ms),
  };
};

const SCAN_ENTRY_SELECT =
  'SELECT host, brand_key, state, source, first_seen_ms, validated_ms, ' +
  'expires_ms, session_id FROM scan_entries';

export const listScanEntryRows = (db: DatabaseSync): ScanEntryRow[] => {
  return db
    .prepare(`${SCAN_ENTRY_SELECT} ORDER BY host`)
    .all()
    .map(scanEntryRowOf);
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
    .map(scanEntryRowOf);
};

// Add or extend: a fresh validation always sets state='active' with
// the new expiry; first_seen_ms survives a re-add (ON CONFLICT keeps
// the original sighting, like a first report).
export const upsertScanEntryRow = (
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
  const r = db
    .prepare(
      "UPDATE scan_entries SET state = 'closed' WHERE host = ? " +
        "AND state != 'closed'",
    )
    .run(host);
  return Number(r.changes);
};

// The sweep's write: active rows past expiry become 'expired'.
// Returns how many rows changed.
export const expireScanEntryRows = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const r = db
    .prepare(
      "UPDATE scan_entries SET state = 'expired' WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .run(nowMs);
  return Number(r.changes);
};

// The sweep's quick check: how many active rows are already past expiry.
export const countExpiredScanEntries = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const r = db
    .prepare(
      "SELECT count(*) AS n FROM scan_entries WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .get(nowMs);
  return num((r as Record<string, unknown> | undefined)?.n);
};
