import type { DatabaseSync } from 'node:sqlite';

import { isValidAccountId, isValidEmail } from '../../core/pure/validate.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { hashPassword } from './password.ts';
import {
  insertLoginRow,
  listLoginRows,
  loginExists,
  type LoginRow,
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

  const normalizedEmail = email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    throw new NxdError('invalid', `invalid email: ${email}`);
  }

  if (loginExists(db, normalizedEmail)) {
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

export const listLogins = (db: DatabaseSync): LoginRow[] => {
  return listLoginRows(db);
};
