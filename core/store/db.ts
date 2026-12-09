import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { NxdError } from '../runtime/errors.ts';
import { STORE_SCHEMA } from './schema.ts';

const BUSY_TIMEOUT_MILLISECONDS = 5000;
const SQLITE_BUSY_CODE = 5;

// Detects a pre-account-split store by its legacy column shapes. The
// read-only pragma checks keep a refused store byte-identical.
export const isPreSplitStoreShape = (database: DatabaseSync): boolean => {
  const hasLegacyLimitsKey =
    database
      .prepare(
        "SELECT name FROM pragma_table_info('limits') WHERE name = 'key'",
      )
      .get() !== undefined;
  if (hasLegacyLimitsKey) {
    return true;
  }
  const userColumns = database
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

  const database = new DatabaseSync(path, {
    timeout: options?.timeout ?? BUSY_TIMEOUT_MILLISECONDS,
  });

  // The shape check runs before the WAL pragma so a refused store stays byte-identical.
  if (isPreSplitStoreShape(database)) {
    database.close();
    throw new NxdError('failed', 'data store predates the account/user split');
  }

  database.exec('PRAGMA journal_mode=WAL');
  database.exec(STORE_SCHEMA);

  // Adds accounts.partner_id to pre-migration stores. The nullable column
  // accepts ALTER TABLE, and a re-run finds it and does nothing.
  const accountColumns = database
    .prepare("SELECT name FROM pragma_table_info('accounts')")
    .all() as { name: string }[];
  if (!accountColumns.some((column) => column.name === 'partner_id')) {
    database.exec(
      'ALTER TABLE accounts ADD COLUMN partner_id TEXT REFERENCES partners (id)',
    );
  }

  // Deletes own_domains rows whose account, user or profile target is gone.
  // On a busy store the sweep is skipped so read-only opens still work.
  try {
    database.exec(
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
    if (!isBusyError(error)) {
      throw error;
    }
  }

  // Foreign keys turn on only after the schema exists.
  database.exec('PRAGMA foreign_keys=ON');

  if (!inMemory) {
    // SQLite creates the database and its -wal/-shm side files with mode 0644
    // minus the umask; the store is root-only business data, so all of
    // them are tightened to 0600.
    for (const suffix of ['', '-shm', '-wal']) {
      const filePath = `${path}${suffix}`;
      if (existsSync(filePath)) {
        chmodSync(filePath, 0o600);
      }
    }
  }

  return database;
};

// Writes a consistent online-backup snapshot. The snapshot holds all
// business data, so it is locked to mode 600.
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
  const database = new DatabaseSync(sourcePath);
  try {
    await backup(database, destinationPath);
  } finally {
    database.close();
  }
  chmodSync(destinationPath, 0o600);
};

const isBusyError = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === 'number' && (code & 0xff) === SQLITE_BUSY_CODE;
};

export const runStoreTransaction = async <T>(
  database: DatabaseSync,
  operation: (database: DatabaseSync) => T | Promise<T>,
): Promise<T> => {
  try {
    database.exec('BEGIN IMMEDIATE');
    const result = await operation(database);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      database.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    if (isBusyError(error)) {
      throw new NxdError('failed', 'data store is busy, try again');
    }
    throw error;
  }
};

// Opens the store, runs the read operation and closes it. A missing file
// returns null without creating the database.
export const readStore = <T>(
  path: string,
  readOperation: (database: DatabaseSync) => T,
): T | null => {
  if (!existsSync(path)) {
    return null;
  }
  const database = openStore(path);
  try {
    return readOperation(database);
  } finally {
    database.close();
  }
};
