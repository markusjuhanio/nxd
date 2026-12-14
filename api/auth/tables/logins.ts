import type { DatabaseSync } from 'node:sqlite';

import { NxdError } from '../../../core/runtime/errors.ts';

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
  account_id: string;
  created_at: string;
  email: string;
  password_hash: string;
  role: UserRole;
}

export const UserRole = {
  AccountAdmin: 'account_admin',
  PartnerAdmin: 'partner_admin',
  SuperAdmin: 'super_admin',
};

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const insertLoginRow = (db: DatabaseSync, row: LoginRow): void => {
  const { account_id, created_at, email, password_hash, role } = row;

  const loginExists = db
    .prepare('SELECT 1 FROM logins WHERE email = ?')
    .get(email);

  if (loginExists) {
    throw new NxdError('conflict', `login with email ${email} already exists`);
  }

  db.prepare(
    'INSERT INTO logins (account_id, created_at, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
  ).run(account_id, created_at, email, password_hash, role);
};
