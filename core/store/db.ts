// The SQLite store engine for the DNS business data, plus the row
// types every table helper shares. openStore creates the data dir with
// mode 711 (traverse-only — dnsdist reads bundle/ below it), refuses a
// pre-account-split store, opens the database with WAL mode, foreign
// keys and a busy timeout, applies the schema and locks the files down
// to mode 600. ':memory:' skips every filesystem touch, for tests.
// runStoreTransaction wraps a callback in BEGIN IMMEDIATE … COMMIT/ROLLBACK:
// that is the cross-process write lock. Busy errors surface as a clean
// NxdError. entities.ts holds the
// accounts/users/profiles/limits/debug_expiries/own_domains table
// helpers and the bulk row swap; catalog.ts the
// lists/safesearch helpers.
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
  acct: string;
  epoch: string;
  user: string;
}

// limits table: scope 'ip' is the per-IP limit ('_' components),
// 'account' the @<acct> shared limit, 'user' the per-user limit —
// unused components stay ''.
export type LimitScope = 'account' | 'ip' | 'user';

export interface LimitRow {
  acct: string;
  scope: LimitScope;
  user: string;
  value: string;
}

// lists table: the blocklist catalog the fetcher
// maintains — url + category synced from LIST_SOURCES by lists-update,
// last_ok (epoch seconds as text, '0' = never fetched), name_count and
// last_error from the same run. check's readListSourcesStatus reads the same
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

export interface ListSourceRow {
  category: ListCategory;
  lastError: string;
  lastOk: string; // epoch seconds as text; '0' = never fetched ok
  nameCount: number;
  url: string;
}

// own_domains table: the own-domain rule set. level is 'profile'
// (acct+user+profile set), 'user' (acct+user set, profile '') or
// 'account' (acct set, user/profile ''). kind 'regex' is the
// (\.|^)name$ shape — name and below. The UNIQUE index allows an
// allow+deny pair on the same name/kind but collapses exact duplicates.
export type OwnDomainAction = 'allow' | 'deny';
export type OwnDomainKind = 'exact' | 'regex';
export type OwnDomainLevel = 'account' | 'profile' | 'user';

export interface OwnDomainRow {
  acct: string;
  action: OwnDomainAction;
  comment: string;
  kind: OwnDomainKind;
  level: OwnDomainLevel;
  name: string;
  profile: string;
  user: string;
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
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  PRIMARY KEY (acct, user)
);
CREATE TABLE IF NOT EXISTS profiles (
  seq INTEGER PRIMARY KEY,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  profile TEXT NOT NULL,
  dl TEXT NOT NULL,
  sni TEXT NOT NULL,
  stats_off INTEGER NOT NULL,
  threatlog_off INTEGER NOT NULL,
  FOREIGN KEY (acct, user) REFERENCES users (acct, user)
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_acct_user_profile ON profiles (acct, user, profile);
CREATE TABLE IF NOT EXISTS limits (
  scope TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  value TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS limits_scope_acct_user ON limits (scope, acct, user);
CREATE TABLE IF NOT EXISTS debug_expiries (
  seq INTEGER PRIMARY KEY,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS own_domains (
  level TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  profile TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS own_domains_key ON own_domains (level, acct, user, profile, name, kind, action);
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
`;

const BUSY_TIMEOUT_MS = 5000;
const SQLITE_BUSY = 5;

// A store written before the account/user split carries the composite
// shapes: limits.key instead of scope/acct/user, users.user as the
// sole PK instead of the (acct, user) pair. Detect on the users PK —
// every legacy store carries it and no new store does; the limits.key
// check alone misses a store so old it has no limits table at all.
// pragma_table_info reads do not modify the file, so callers can run
// this before any write pragma. openStore refuses such a store and
// restore-test reports it — there is no migration anymore.
export const isPreSplitStoreShape = (db: DatabaseSync): boolean => {
  const hasLegacyLimitsKey =
    db
      .prepare(
        "SELECT name FROM pragma_table_info('limits') WHERE name = 'key'",
      )
      .get() !== undefined;
  if (hasLegacyLimitsKey) {
    return true;
  }
  const userColumns = db
    .prepare("SELECT name, pk FROM pragma_table_info('users')")
    .all() as { name: string; pk: number }[];
  return (
    userColumns.length > 0 &&
    userColumns.some((column) => column.name === 'acct' && column.pk === 0)
  );
};

export const openStore = (
  path: string,
  options?: { timeout?: number },
): DatabaseSync => {
  const inMemory = path === ':memory:';
  if (!inMemory) {
    const dataDirectory = dirname(path);
    // 0711: traverse-only for non-root — dnsdist (_dnsdist) must reach
    // bundle/ below while the store files themselves stay 0600 root.
    mkdirSync(dataDirectory, { mode: 0o711, recursive: true });
    chmodSync(dataDirectory, 0o711);
  }

  const db = new DatabaseSync(path, {
    timeout: options?.timeout ?? BUSY_TIMEOUT_MS,
  });

  // The shape check runs before the WAL pragma so a refused store
  // stays byte-identical — pragma_table_info reads modify nothing.
  if (isPreSplitStoreShape(db)) {
    db.close();
    throw new NxdError('failed', 'data store predates the account/user split');
  }

  db.exec('PRAGMA journal_mode=WAL');
  db.exec(STORE_SCHEMA);

  // Delete own_domains rows whose target no longer has an entity row;
  // they are dead data. The target of level 'account' is an accounts.id,
  // of level 'user' a users (acct,user) pair, of level 'profile' a
  // profiles (acct,user,profile) triple. Rows with an unknown level are
  // deleted too. The sweep is one-way and runs on every open. On a busy
  // store it is skipped: the DELETE needs the write lock, and a failed
  // open would break readStore's WAL reads — the next open retries.
  try {
    db.exec(
      'DELETE FROM own_domains WHERE ' +
        "level NOT IN ('account', 'user', 'profile') OR " +
        "(level = 'account' AND NOT EXISTS " +
        '(SELECT 1 FROM accounts WHERE accounts.id = own_domains.acct)) OR ' +
        "(level = 'user' AND NOT EXISTS " +
        '(SELECT 1 FROM users WHERE users.acct = own_domains.acct AND users.user = own_domains.user)) OR ' +
        "(level = 'profile' AND NOT EXISTS " +
        '(SELECT 1 FROM profiles WHERE profiles.acct = own_domains.acct ' +
        'AND profiles.user = own_domains.user ' +
        'AND profiles.profile = own_domains.profile))',
    );
  } catch (error) {
    if (!isBusy(error)) {
      throw error;
    }
  }

  // FK enforcement turns on only after the schema exists — the
  // profiles FK references users, created in the same batch.
  db.exec('PRAGMA foreign_keys=ON');

  if (!inMemory) {
    // SQLite creates the db and its -wal/-shm side files with mode 0644
    // minus the umask; the store is root-only business data, so all of
    // them are tightened to 0600.
    for (const suffix of ['', '-shm', '-wal']) {
      const filePath = `${path}${suffix}`;
      if (existsSync(filePath)) {
        chmodSync(filePath, 0o600);
      }
    }
  }

  return db;
};

// A consistent snapshot of the store for backups:
// node:sqlite's online backup API produces a single clean file even
// while the source is WAL. A missing source is an error — the caller
// decides absent vs failed; a missing destination parent is the caller's job
// too. The snapshot holds all business data, so it is locked to mode
// 600 (backup() lands the destination at the default umask).
export const snapshotStore = async (
  sourcePath: string,
  destinationPath: string,
): Promise<void> => {
  if (!existsSync(sourcePath)) {
    throw new NxdError(
      'not-found',
      `store snapshot source missing: ${sourcePath}`,
    );
  }
  const db = new DatabaseSync(sourcePath);
  try {
    await backup(db, destinationPath);
  } finally {
    db.close();
  }
  chmodSync(destinationPath, 0o600);
};

const isBusy = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === 'number' && (code & 0xff) === SQLITE_BUSY;
};

export const runStoreTransaction = async <T>(
  db: DatabaseSync,
  operation: (db: DatabaseSync) => T | Promise<T>,
): Promise<T> => {
  try {
    db.exec('BEGIN IMMEDIATE');
    const result = await operation(db);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    if (isBusy(error)) {
      throw new NxdError('failed', 'data store is busy, try again');
    }
    throw error;
  }
};

export const requireText = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new NxdError('failed', 'store returned a non-text value');
  }
  return value;
};

export const requireNumber = (value: unknown): number => {
  if (typeof value !== 'number') {
    throw new NxdError('failed', 'store returned a non-number value');
  }
  return value;
};

// Read helper for the store's readers: opens the db, runs the read operation, closes.
// A missing file returns null so callers degrade to an empty set —
// openStore is never reached, so a read never creates the database.
export const readStore = <T>(
  path: string,
  readOperation: (db: DatabaseSync) => T,
): T | null => {
  if (!existsSync(path)) {
    return null;
  }
  const db = openStore(path);
  try {
    return readOperation(db);
  } finally {
    db.close();
  }
};
