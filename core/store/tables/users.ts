// core/store/tables/users.ts — the users + profiles tables: their
// CREATE text, the row types and every helper that reads or writes
// them. The two tables stay in one file — the profiles FK references
// users and deleteProfilelessUserRow couples them. Every lookup keys
// on the (acct, user) pair — a bare user name can exist under several
// accounts.
import type { DatabaseSync } from 'node:sqlite';

import { NxdError } from '../../runtime/errors.ts';
import { requireNumber, requireText } from '../guards.ts';

export const USERS_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  PRIMARY KEY (acct, user)
);
`;

export const PROFILES_SCHEMA = `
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
`;

// UserRow is the users table's {user, acct} pair — the shape
// resolveUser consumes.
export interface UserRow {
  acct: string;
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

const parseUserRow = (rawRow: Record<string, unknown>): UserRow => {
  return { acct: requireText(rawRow.acct), user: requireText(rawRow.user) };
};

const parseProfileRow = (rawRow: Record<string, unknown>): ProfileRow => {
  return {
    acct: requireText(rawRow.acct),
    dl: requireText(rawRow.dl),
    profile: requireText(rawRow.profile),
    sni: requireText(rawRow.sni),
    statsOff: requireNumber(rawRow.stats_off) === 1,
    threatlogOff: requireNumber(rawRow.threatlog_off) === 1,
    user: requireText(rawRow.user),
  };
};

const PROFILE_SELECT =
  'SELECT acct, user, profile, dl, sni, stats_off, threatlog_off FROM profiles';

export const listUserRows = (db: DatabaseSync): UserRow[] => {
  return db
    .prepare('SELECT acct, user FROM users ORDER BY acct, user')
    .all()
    .map(parseUserRow);
};

export const getUserRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
): UserRow | null => {
  const result = db
    .prepare('SELECT acct, user FROM users WHERE acct = ? AND user = ?')
    .get(acct, user);
  return result === undefined ? null : parseUserRow(result);
};

export const insertUserRow = (db: DatabaseSync, row: UserRow): void => {
  db.prepare('INSERT INTO users (acct, user) VALUES (?, ?)').run(
    row.acct,
    row.user,
  );
};

// Deletes the users row only when its last profile is already gone —
// the users table is derived state, never left profile-less.
export const deleteProfilelessUserRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
): number => {
  const result = db
    .prepare(
      'DELETE FROM users WHERE acct = ? AND user = ? AND NOT EXISTS ' +
        '(SELECT 1 FROM profiles WHERE profiles.acct = users.acct ' +
        'AND profiles.user = users.user)',
    )
    .run(acct, user);
  return Number(result.changes);
};

export const getProfileRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
  profile: string,
): ProfileRow | null => {
  const result = db
    .prepare(`${PROFILE_SELECT} WHERE acct = ? AND user = ? AND profile = ?`)
    .get(acct, user, profile);
  return result === undefined ? null : parseProfileRow(result);
};

// All profile rows in seq order, or one user's when acct+user are
// given, or one account's when only acct is given.
export const listProfileRows = (
  db: DatabaseSync,
  acct?: string,
  user?: string,
): ProfileRow[] => {
  const conditions: string[] = [];
  const parameters: string[] = [];
  if (acct !== undefined) {
    conditions.push('acct = ?');
    parameters.push(acct);
  }
  if (user !== undefined) {
    conditions.push('user = ?');
    parameters.push(user);
  }
  const where =
    conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`;
  const stmt = db.prepare(`${PROFILE_SELECT}${where} ORDER BY seq`);
  return stmt.all(...parameters).map(parseProfileRow);
};

export const insertProfileRow = (db: DatabaseSync, row: ProfileRow): void => {
  db.prepare(
    'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    row.acct,
    row.user,
    row.profile,
    row.dl,
    row.sni,
    row.statsOff ? 1 : 0,
    row.threatlogOff ? 1 : 0,
  );
};

export const deleteProfileRows = (
  db: DatabaseSync,
  acct: string,
  user: string,
  profile: string,
): number => {
  const result = db
    .prepare('DELETE FROM profiles WHERE acct = ? AND user = ? AND profile = ?')
    .run(acct, user, profile);
  return Number(result.changes);
};

// Single-field rotate (dl/sni): the UPDATE runs only while the stored
// secret still equals expected. 0 changes means the row is gone or the
// secret already rotated; the caller checks which one happened.
export const updateProfileCredentialField = (
  db: DatabaseSync,
  acct: string,
  user: string,
  profile: string,
  field: 'dl' | 'sni',
  expected: string,
  value: string,
): number => {
  // the column name is placed into the UPDATE string, so it must be
  // one of the two allowed names; the runtime check stays because
  // JavaScript callers bypass the union type
  if (!['dl', 'sni'].includes(field)) {
    throw new NxdError('invalid', `unknown profile field: ${field}`);
  }
  const result = db
    .prepare(
      `UPDATE profiles SET ${field} = ? WHERE acct = ? AND user = ? ` +
        `AND profile = ? AND ${field} = ?`,
    )
    .run(value, acct, user, profile, expected);
  return Number(result.changes);
};

// stats_off on every profile row of the user — 'on' clears the flag,
// 'off' sets it.
export const setProfileStatsOff = (
  db: DatabaseSync,
  acct: string,
  user: string,
  statsOff: boolean,
): number => {
  const result = db
    .prepare('UPDATE profiles SET stats_off = ? WHERE acct = ? AND user = ?')
    .run(statsOff ? 1 : 0, acct, user);
  return Number(result.changes);
};

export const setProfileThreatlogOff = (
  db: DatabaseSync,
  acct: string,
  user: string,
  threatlogOff: boolean,
): number => {
  const result = db
    .prepare(
      'UPDATE profiles SET threatlog_off = ? WHERE acct = ? AND user = ?',
    )
    .run(threatlogOff ? 1 : 0, acct, user);
  return Number(result.changes);
};
