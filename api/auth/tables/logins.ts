import type { DatabaseSync } from 'node:sqlite';

import { normalizeEmail } from '../../../core/pure/format.ts';
import { requireText } from '../../../core/store/guards.ts';

// TODO: use runStoreTransaction

export const LOGINS_SCHEMA = `
CREATE TABLE IF NOT EXISTS logins (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  account_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;

export interface LoginRow {
  accountId: string;
  createdAt: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}

export interface LoggedUser {
  accountId: string;
  email: string;
  role: UserRole;
}

export const UserRole = {
  AccountAdmin: 'account_admin',
  PartnerAdmin: 'partner_admin',
  SuperAdmin: 'super_admin',
};

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const addLoginRow = (db: DatabaseSync, row: LoginRow): void => {
  const { accountId, createdAt, email, passwordHash, role } = row;

  db.prepare(
    'INSERT INTO logins (account_id, created_at, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
  ).run(accountId, createdAt, email, passwordHash, role);
};

export const getLoginRows = (db: DatabaseSync): LoginRow[] => {
  return db
    .prepare('SELECT * FROM logins')
    .all()
    .map((row: Record<string, unknown>): LoginRow => ({
      accountId: requireText(row.account_id),
      createdAt: requireText(row.created_at),
      email: requireText(row.email),
      passwordHash: requireText(row.password_hash),
      role: requireText(row.role),
    }));
};

export const getLoginByEmail = (
  db: DatabaseSync,
  email: string,
): LoginRow | null => {
  const normalizedEmail = normalizeEmail(email);
  const row = db
    .prepare('SELECT * FROM logins WHERE email = ?')
    .get(normalizedEmail);
  if (!row) {
    return null;
  }

  return {
    accountId: requireText(row.account_id),
    createdAt: requireText(row.created_at),
    email: requireText(row.email),
    passwordHash: requireText(row.password_hash),
    role: requireText(row.role),
  };
};

export const updateLoginRow = (db: DatabaseSync, row: LoginRow): void => {
  const { email, passwordHash, role } = row;

  db.prepare(
    'UPDATE logins SET password_hash = ?, role = ? WHERE email = ?',
  ).run(passwordHash, role, email);
};

export const deleteLoginRow = (db: DatabaseSync, email: string): void => {
  const normalizedEmail = normalizeEmail(email);
  db.prepare('DELETE FROM logins WHERE email = ?').run(normalizedEmail);
};
