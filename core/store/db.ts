// The SQLite store engine for the DNS business data, plus the row
// types every table helper shares. openStore creates the data dir with
// mode 711 (traverse-only — dnsdist reads bundle/ below it), opens the
// database with WAL mode, foreign keys and a busy timeout, applies the
// schema and locks the files down to mode 600. ':memory:' skips every
// filesystem touch, for tests. withStore wraps a callback in BEGIN
// IMMEDIATE … COMMIT/ROLLBACK: that is the cross-process write lock.
// Busy errors surface as a clean NxdError. entities.ts holds the
// accounts/users/profiles/limits/debug_expiries/own_domains table
// helpers and the bulk row swap; catalog.ts the
// lists/safesearch/scan_entries helpers.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { NxdError } from '../runtime/errors.ts';

// The store's row types. StoreRows is the set
// replaceStoreRows/loadStoreRows replace as a whole (test seeding).
export interface AccountRow {
  contact: string;
  id: string;
  maxProfiles: string;
  maxUsers: string;
}

export interface DebugRow {
  epoch: string;
  user: string;
}

export interface LimitRow {
  key: string;
  value: string;
}

// lists table: the blocklist catalog the fetcher
// maintains — url + category synced from LIST_SOURCES by lists-update,
// last_ok (epoch seconds as text, '0' = never fetched), name_count and
// last_error from the same run. check's listsStatus reads the same
// status columns, so writer and reader must change together.
export type ListCategory =
  | 'ads'
  | 'adult'
  | 'bypass'
  | 'dyndns'
  | 'gambling'
  | 'nosafesearch'
  | 'piracy'
  | 'threat';

export interface ListRow {
  category: ListCategory;
  lastError: string;
  lastOk: string; // epoch seconds as text; '0' = never fetched ok
  nameCount: number;
  url: string;
}

// own_domains table: the own-domain rule set. level is profile
// 'user/profile', user 'user' or account 'account'. kind 'regex' is the
// (\.|^)name$ shape — name and below. The UNIQUE index allows an
// allow+deny pair on the same name/kind but collapses exact duplicates.
export type OwnDomainAction = 'allow' | 'deny';
export type OwnDomainKind = 'exact' | 'regex';
export type OwnDomainLevel = 'account' | 'profile' | 'user';

export interface OwnDomainRow {
  action: OwnDomainAction;
  comment: string;
  kind: OwnDomainKind;
  level: OwnDomainLevel;
  name: string;
  target: string;
}

export interface ProfileRow {
  acct: string;
  dl: string;
  profile: string;
  sni: string;
  statsOff: boolean;
  threatlogOff: boolean;
  user: string;
}

export interface SafesearchRow {
  ips: string;
  target: string;
}

// scan_entries table: validated temporary blocks the blocklistEntries
// generator emits as threat-category records. Rows in state 'active'
// whose expires_ms is in the future block; 'expired' is the sweep's mark
// after expiry, and 'closed' is the state set by removal or a rejected
// revalidation, which scan publishing does not revive.
// Times are epoch milliseconds as INTEGER — the scamwatch queue's
// _ms convention, not debug_expiries' epoch-seconds text.
export type ScanEntrySource = 'manual' | 'scan';
export type ScanEntryState = 'active' | 'closed' | 'expired';

export interface ScanEntryRow {
  brandKey: string;
  expiresMs: number;
  firstSeenMs: number;
  host: string;
  sessionId: string;
  source: ScanEntrySource;
  state: ScanEntryState;
  validatedMs: number;
}

export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  profiles: ProfileRow[];
}

// UserRow is the users table's {user, acct} pair — the shape
// resolveUser consumes.
export interface UserRow {
  acct: string;
  user: string;
}

export const STORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  contact TEXT NOT NULL,
  max_users TEXT NOT NULL,
  max_profiles TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_id ON accounts (id);
CREATE TABLE IF NOT EXISTS users (
  user TEXT PRIMARY KEY,
  acct TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users (user),
  profile TEXT NOT NULL,
  dl TEXT NOT NULL,
  sni TEXT NOT NULL,
  acct TEXT NOT NULL,
  stats_off INTEGER NOT NULL,
  threatlog_off INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_user_profile ON profiles (user, profile);
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS debug_expiries (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS own_domains (
  level TEXT NOT NULL,
  target TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS own_domains_key ON own_domains (level, target, name, kind, action);
CREATE TABLE IF NOT EXISTS lists (
  url TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  last_ok TEXT NOT NULL,
  name_count INTEGER NOT NULL,
  last_error TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS safesearch (
  target TEXT PRIMARY KEY,
  ips TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_entries (
  host TEXT PRIMARY KEY,
  brand_key TEXT NOT NULL,
  state TEXT NOT NULL,
  source TEXT NOT NULL,
  first_seen_ms INTEGER NOT NULL,
  validated_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  session_id TEXT NOT NULL
);
`;

const BUSY_TIMEOUT_MS = 5000;
const SQLITE_BUSY = 5;

export const openStore = (
  path: string,
  opts?: { timeout?: number },
): DatabaseSync => {
  const memory = path === ':memory:';
  if (!memory) {
    const dir = dirname(path);
    // 0711: traverse-only for non-root — dnsdist (_dnsdist) must reach
    // bundle/ below while the store files themselves stay 0600 root.
    mkdirSync(dir, { mode: 0o711, recursive: true });
    chmodSync(dir, 0o711);
  }

  const db = new DatabaseSync(path, {
    timeout: opts?.timeout ?? BUSY_TIMEOUT_MS,
  });

  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(STORE_SCHEMA);

  // Drop the old profiles.ecs and profiles.path columns when they
  // exist. The drop is one-way; the data in them is dead.
  for (const col of ['ecs', 'path']) {
    const has = db
      .prepare("SELECT name FROM pragma_table_info('profiles') WHERE name = ?")
      .get(col);
    if (has !== undefined) {
      db.exec(`ALTER TABLE profiles DROP COLUMN ${col}`);
    }
  }

  const hasThreatlogOff = db
    .prepare("SELECT name FROM pragma_table_info('profiles') WHERE name = ?")
    .get('threatlog_off');
  if (hasThreatlogOff === undefined) {
    db.exec(
      'ALTER TABLE profiles ADD COLUMN threatlog_off INTEGER NOT NULL DEFAULT 0',
    );
  }

  // Copy the rows of the old block_entries and scam_entries tables
  // into scan_entries, then drop the old table. INSERT OR IGNORE keeps
  // the scan_entries row when a row for the same host already exists.
  for (const old of ['block_entries', 'scam_entries']) {
    const hasOld = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      )
      .get(old);
    if (hasOld !== undefined) {
      db.exec(
        `INSERT OR IGNORE INTO scan_entries SELECT * FROM ${old}; ` +
          `DROP TABLE ${old};`,
      );
    }
  }

  // Delete own_domains rows whose target no longer has an entity row;
  // they are dead data. The target of level 'account' is an accounts.id,
  // of level 'user' a users.user, of level 'profile' a user+'/'+profile
  // pair (ownStoreKey's shapes). Rows with an unknown level are deleted
  // too. The sweep is one-way and runs on every open. On a busy store it
  // is skipped: the DELETE needs the write lock, and a failed open would
  // break readStore's WAL reads — the next open retries.
  try {
    db.exec(
      'DELETE FROM own_domains WHERE ' +
        "level NOT IN ('account', 'user', 'profile') OR " +
        "(level = 'account' AND NOT EXISTS " +
        '(SELECT 1 FROM accounts WHERE accounts.id = own_domains.target)) OR ' +
        "(level = 'user' AND NOT EXISTS " +
        '(SELECT 1 FROM users WHERE users.user = own_domains.target)) OR ' +
        "(level = 'profile' AND NOT EXISTS " +
        "(SELECT 1 FROM profiles WHERE profiles.user || '/' || profiles.profile = own_domains.target))",
    );
  } catch (err) {
    if (!isBusy(err)) {
      throw err;
    }
  }

  if (!memory) {
    // SQLite creates the db and its -wal/-shm side files with mode 0644
    // minus the umask; the store is root-only business data, so all of
    // them are tightened to 0600.
    for (const suffix of ['', '-shm', '-wal']) {
      const p = `${path}${suffix}`;
      if (existsSync(p)) {
        chmodSync(p, 0o600);
      }
    }
  }

  return db;
};

// A consistent snapshot of the store for backups:
// node:sqlite's online backup API produces a single clean file even
// while the source is WAL. A missing source is an error — the caller
// decides absent vs failed; a missing dest parent is the caller's job
// too. The snapshot holds all business data, so it is locked to mode
// 600 (backup() lands the dest at the default umask).
export const snapshotStore = async (
  src: string,
  dest: string,
): Promise<void> => {
  if (!existsSync(src)) {
    throw new NxdError('not-found', `store snapshot source missing: ${src}`);
  }
  const db = new DatabaseSync(src);
  try {
    await backup(db, dest);
  } finally {
    db.close();
  }
  chmodSync(dest, 0o600);
};

const isBusy = (err: unknown): boolean => {
  if (!(err instanceof Error)) {
    return false;
  }
  const code = (err as { errcode?: unknown }).errcode;
  return typeof code === 'number' && (code & 0xff) === SQLITE_BUSY;
};

export const withStore = async <T>(
  db: DatabaseSync,
  fn: (db: DatabaseSync) => T | Promise<T>,
): Promise<T> => {
  try {
    db.exec('BEGIN IMMEDIATE');
    const out = await fn(db);
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    if (isBusy(err)) {
      throw new NxdError('failed', 'data store is busy, try again');
    }
    throw err;
  }
};

export const txt = (v: unknown): string => {
  if (typeof v !== 'string') {
    throw new NxdError('failed', 'store returned a non-text value');
  }
  return v;
};

export const num = (v: unknown): number => {
  if (typeof v !== 'number') {
    throw new NxdError('failed', 'store returned a non-number value');
  }
  return v;
};

// Read helper for the store's readers: opens the db, runs fn, closes.
// A missing file returns null so callers degrade to an empty set —
// openStore is never reached, so a read never creates the database.
export const readStore = <T>(
  path: string,
  fn: (db: DatabaseSync) => T,
): T | null => {
  if (!existsSync(path)) {
    return null;
  }
  const db = openStore(path);
  try {
    return fn(db);
  } finally {
    db.close();
  }
};
