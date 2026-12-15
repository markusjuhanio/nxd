import type { DatabaseSync } from 'node:sqlite';

import { normalizeEmail } from '../../core/pure/format.ts';
import { isValidAccountId, isValidEmail } from '../../core/pure/validate.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { hashPassword } from './password.ts';
import {
  deleteLoginRow,
  getLoginByEmail,
  insertLoginRow,
  listLoginRows,
  type LoginRow,
  updateLoginRow,
  UserRole,
} from './tables/logins.ts';

export const addLogin = async (
  db: DatabaseSync,
  data: {
    accountId: string;
    email: string;
    password: string;
    role?: UserRole;
  },
): Promise<void> => {
  const { accountId, email, password, role = UserRole.AccountAdmin } = data;

  if (!isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  if (!Object.values(UserRole).includes(role)) {
    throw new NxdError('invalid', `invalid role: ${role}`);
  }

  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(normalizedEmail)) {
    throw new NxdError('invalid', `invalid email: ${email}`);
  }

  if (getLoginByEmail(db, normalizedEmail)) {
    throw new NxdError(
      'conflict',
      `login with email ${normalizedEmail} already exists`,
    );
  }

  const passwordHash = await hashPassword(password);

  const createdAt = new Date().toISOString();

  const loginRow: LoginRow = {
    accountId,
    createdAt,
    email: normalizedEmail,
    passwordHash,
    role,
  };

  insertLoginRow(db, loginRow);
};

export const setPassword = async (
  db: DatabaseSync,
  data: { email: string; password: string },
): Promise<void> => {
  const loginRow = getLoginByEmail(db, data.email);
  if (!loginRow) {
    throw new NxdError('not-found', `login with email ${data.email} not found`);
  }

  const passwordHash = await hashPassword(data.password);

  const updatedLoginRow: LoginRow = {
    ...loginRow,
    passwordHash,
  };

  updateLoginRow(db, updatedLoginRow);
};

export const setRole = (
  db: DatabaseSync,
  data: { email: string; role: UserRole },
): void => {
  const loginRow = getLoginByEmail(db, data.email);
  if (!loginRow) {
    throw new NxdError('not-found', `login with email ${data.email} not found`);
  }

  if (!Object.values(UserRole).includes(data.role)) {
    throw new NxdError('invalid', `invalid role: ${data.role}`);
  }

  const updatedLoginRow: LoginRow = {
    ...loginRow,
    role: data.role,
  };

  updateLoginRow(db, updatedLoginRow);
};

export const deleteLogin = (
  db: DatabaseSync,
  data: { email: string },
): void => {
  const normalizedEmail = normalizeEmail(data.email);
  if (!isValidEmail(normalizedEmail)) {
    throw new NxdError('invalid', `invalid email: ${data.email}`);
  }
  deleteLoginRow(db, normalizedEmail);
};

export const listLogins = (db: DatabaseSync): LoginRow[] => {
  return listLoginRows(db);
};
