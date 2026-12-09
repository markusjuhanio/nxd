// The SQLite store engine for the DNS business data. openStore creates
// the data dir with mode 711 (traverse-only — dnsdist reads bundle/
// below it), refuses a pre-account-split store, opens the database
// with WAL mode, foreign keys and a busy timeout, applies STORE_SCHEMA
// and locks the files down to mode 600. ':memory:' skips every
// filesystem touch, for tests. runStoreTransaction wraps a callback in
// BEGIN IMMEDIATE … COMMIT/ROLLBACK: that is the cross-process write
// lock. Busy errors surface as a clean NxdError. schema.ts assembles
// STORE_SCHEMA from the per-table DDL in tables/; guards.ts holds the
// row-codec guards, rows.ts the bulk StoreRows swap.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { NxdError } from '../runtime/errors.ts';
import { STORE_SCHEMA } from './schema.ts';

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

  // The partner level added accounts.partner_id after the store already
  // existed — the project's first column migration. CREATE TABLE IF NOT
  // EXISTS cannot add it to an old file, so probe pragma_table_info (the
  // same read-only check isPreSplitStoreShape uses) and ALTER TABLE once.
  // The column is nullable with no default, which ALTER TABLE accepts,
  // and old rows read back as partnerId null. Runs before
  // PRAGMA foreign_keys=ON; a re-run finds the column and does nothing.
  const accountColumns = db
    .prepare("SELECT name FROM pragma_table_info('accounts')")
    .all() as { name: string }[];
  if (!accountColumns.some((column) => column.name === 'partner_id')) {
    db.exec(
      'ALTER TABLE accounts ADD COLUMN partner_id TEXT REFERENCES partners (id)',
    );
  }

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
