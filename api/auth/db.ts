import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { NxdError } from '../../core/runtime/errors.ts';
import { isPreSplitStoreShape } from '../../core/store/db.ts';
import { AUTH_STORE_SCHEMA } from './schema.ts';

const BUSY_TIMEOUT_MILLISECONDS = 5000;

export const openAuthStore = (
  path: string,
  options?: { timeout?: number },
): DatabaseSync => {
  const inMemory = path === ':memory:';
  if (!inMemory) {
    const dataDirectory = dirname(path);
    // 0700: only nxd-api can read, write, and traverse the auth directory.
    mkdirSync(dataDirectory, { mode: 0o700, recursive: true });
    chmodSync(dataDirectory, 0o700);
  }

  const database = new DatabaseSync(path, {
    timeout: options?.timeout ?? BUSY_TIMEOUT_MILLISECONDS,
  });

  // the shape check runs before the WAL pragma so a refused store stays byte-identical.
  if (isPreSplitStoreShape(database)) {
    database.close();
    throw new NxdError('failed', 'data store predates the account/user split');
  }

  database.exec('PRAGMA journal_mode=WAL');
  database.exec(AUTH_STORE_SCHEMA);

  // foreign keys turn on only after the schema exists.
  database.exec('PRAGMA foreign_keys=ON');

  if (inMemory) {
    return database;
  }

  // SQLite creates the database and its -wal/-shm side files with mode 0644
  // minus the umask; the store is root-only business data, so all of
  // them are tightened to 0600.
  for (const suffix of ['', '-shm', '-wal']) {
    const filePath = `${path}${suffix}`;
    if (existsSync(filePath)) {
      chmodSync(filePath, 0o600);
    }
  }

  return database;
};
