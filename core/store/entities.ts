// core/store/entities.ts — the business-entity table helpers:
// accounts, users+profiles, limits, debug_expiries, own_domains, plus
// the loadStoreRows/replaceStoreRows bulk swap. The row types and the
// store engine (openStore/runStoreTransaction/readStore/snapshotStore) live in
// db.ts; the catalog tables' helpers in catalog.ts.
import type { DatabaseSync } from 'node:sqlite';

import { userKey } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  type AccountRow,
  type DebugRow,
  type LimitRow,
  type LimitScope,
  type OwnDomainRow,
  type ProfileRow,
  requireNumber,
  requireText,
  type StoreRows,
  type UserRow,
} from './db.ts';

// accounts table helpers: the account row type is AccountRow;
// quota values stay exact text so '08' keeps its leading zero.
const parseAccountRow = (rawRow: Record<string, unknown>): AccountRow => {
  return {
    contact: requireText(rawRow.contact),
    id: requireText(rawRow.id),
    maxProfiles: requireText(rawRow.max_profiles),
    maxUsers: requireText(rawRow.max_users),
  };
};

export const listAccountRows = (db: DatabaseSync): AccountRow[] => {
  return db
    .prepare(
      'SELECT id, contact, max_users, max_profiles FROM accounts ORDER BY seq',
    )
    .all()
    .map(parseAccountRow);
};

export const getAccountRow = (
  db: DatabaseSync,
  id: string,
): AccountRow | null => {
  const result = db
    .prepare(
      'SELECT id, contact, max_users, max_profiles FROM accounts WHERE id = ?',
    )
    .get(id);
  return result === undefined ? null : parseAccountRow(result);
};

export const insertAccountRow = (db: DatabaseSync, row: AccountRow): void => {
  db.prepare(
    'INSERT INTO accounts (id, contact, max_users, max_profiles) ' +
      'VALUES (?, ?, ?, ?)',
  ).run(row.id, row.contact, row.maxUsers, row.maxProfiles);
};

// Returns the affected row count so the caller can detect an account
// deleted between its pre-check and BEGIN IMMEDIATE.
export const setAccountQuotaRow = (
  db: DatabaseSync,
  id: string,
  maxUsers: string,
  maxProfiles: string,
): number => {
  const result = db
    .prepare('UPDATE accounts SET max_users = ?, max_profiles = ? WHERE id = ?')
    .run(maxUsers, maxProfiles, id);
  return Number(result.changes);
};

export const deleteAccountRow = (db: DatabaseSync, id: string): void => {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
};

// users + profiles table helpers: the writers' row access inside
// BEGIN IMMEDIATE transactions. Every lookup keys on the (acct, user)
// pair — a bare user name can exist under several accounts.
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

// formatLimitRowKey maps a LimitRow back to the flat key the readers use:
// '_ip' for the per-IP limit, '@<acct>' for the account limit,
// 'acct/user' for the per-user limit.
export const formatLimitRowKey = (row: LimitRow): string => {
  if (row.scope === 'ip') {
    return '_ip';
  }
  if (row.scope === 'account') {
    return `@${row.acct}`;
  }
  return userKey(row.acct, row.user);
};

const parseLimitRow = (rawRow: Record<string, unknown>): LimitRow => {
  return {
    acct: requireText(rawRow.acct),
    scope: requireText(rawRow.scope) as LimitScope,
    user: requireText(rawRow.user),
    value: requireText(rawRow.value),
  };
};

// limits table helper: key order like loadStoreRows — the rate-limit
// read mode prints sorted keys anyway.
export const listLimitRows = (db: DatabaseSync): LimitRow[] => {
  return db
    .prepare(
      'SELECT scope, acct, user, value FROM limits ORDER BY scope, acct, user',
    )
    .all()
    .map(parseLimitRow);
};

// Single-key limit writes for applyRateLimit: the value is stored exactly
// as given, so '08' keeps its leading zero.
export const setLimitRow = (
  db: DatabaseSync,
  row: { acct: string; scope: LimitScope; user: string },
  value: string,
): void => {
  db.prepare(
    'INSERT OR REPLACE INTO limits (scope, acct, user, value) VALUES (?, ?, ?, ?)',
  ).run(row.scope, row.acct, row.user, value);
};

export const deleteLimitRow = (
  db: DatabaseSync,
  row: { acct: string; scope: LimitScope; user: string },
): void => {
  db.prepare(
    'DELETE FROM limits WHERE scope = ? AND acct = ? AND user = ?',
  ).run(row.scope, row.acct, row.user);
};

const parseDebugRow = (rawRow: Record<string, unknown>): DebugRow => {
  return {
    acct: requireText(rawRow.acct),
    epoch: requireText(rawRow.epoch),
    user: requireText(rawRow.user),
  };
};

// debug_expiries rows in seq order; duplicate users keep every row,
// so a reader that uses the last row sees the newest one.
export const listDebugRows = (db: DatabaseSync): DebugRow[] => {
  return db
    .prepare('SELECT acct, user, epoch FROM debug_expiries ORDER BY seq')
    .all()
    .map(parseDebugRow);
};

// debug_expiries table helpers: setDebugMode's row access inside BEGIN
// IMMEDIATE. epoch stays exact text, so the CAST is what makes the
// expiry comparison numeric. One call drops the target user's rows
// (duplicates collapse) and every expired row.
export const deleteDebugRows = (
  db: DatabaseSync,
  acct: string,
  user: string,
  nowSec: number,
): void => {
  db.prepare(
    'DELETE FROM debug_expiries WHERE (acct = ? AND user = ?) ' +
      'OR CAST(epoch AS INTEGER) <= ?',
  ).run(acct, user, nowSec);
};

export const insertDebugRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
  epoch: string,
): void => {
  db.prepare(
    'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
  ).run(acct, user, epoch);
};

const parseOwnDomainRow = (rawRow: Record<string, unknown>): OwnDomainRow => {
  return {
    acct: requireText(rawRow.acct),
    action: requireText(rawRow.action) as OwnDomainRow['action'],
    comment: requireText(rawRow.comment),
    kind: requireText(rawRow.kind) as OwnDomainRow['kind'],
    level: requireText(rawRow.level) as OwnDomainRow['level'],
    name: requireText(rawRow.name),
    profile: requireText(rawRow.profile),
    user: requireText(rawRow.user),
  };
};

const OWN_DOMAIN_SELECT =
  'SELECT level, acct, user, profile, name, kind, action, comment ' +
  'FROM own_domains';

// own_domains rows in the UNIQUE key's order — the deterministic view
// the tests and readers share.
export const listOwnDomainRows = (db: DatabaseSync): OwnDomainRow[] => {
  return db
    .prepare(
      `${OWN_DOMAIN_SELECT} ORDER BY level, acct, user, profile, name, kind, action`,
    )
    .all()
    .map(parseOwnDomainRow);
};

// The (level, acct, user, profile) tuple own_domains rows key on —
// unused components are ''.
export interface OwnDomainKey {
  acct: string;
  level: OwnDomainRow['level'];
  profile: string;
  user: string;
}

// name+kind narrow a count/delete to one rule's rows (both actions);
// either both or neither — giving only one of them is a caller bug.
const validateOwnRuleSelector = (
  name: string | undefined,
  kind: OwnDomainRow['kind'] | undefined,
): { kind: OwnDomainRow['kind']; name: string } | null => {
  if ((name === undefined) !== (kind === undefined)) {
    throw new NxdError('invalid', 'name and kind must be given together');
  }
  return name === undefined || kind === undefined ? null : { kind, name };
};

const buildOwnDomainKeyFilter = (
  key: OwnDomainKey,
): { conditions: string[]; parameters: string[] } => {
  return {
    conditions: ['level = ?', 'acct = ?', 'user = ?', 'profile = ?'],
    parameters: [key.level, key.acct, key.user, key.profile],
  };
};

export const countOwnDomainRows = (
  db: DatabaseSync,
  key: OwnDomainKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
  action?: OwnDomainRow['action'],
): number => {
  const ruleSelector = validateOwnRuleSelector(name, kind);
  const { conditions, parameters } = buildOwnDomainKeyFilter(key);

  if (ruleSelector !== null) {
    conditions.push('name = ?', 'kind = ?');
    parameters.push(ruleSelector.name, ruleSelector.kind);
  }

  // the rule cap's per-action count (user/account) passes action
  if (action !== undefined) {
    conditions.push('action = ?');
    parameters.push(action);
  }

  const result = db
    .prepare(
      `SELECT count(*) AS n FROM own_domains WHERE ${conditions.join(' AND ')}`,
    )
    .get(...parameters);
  return requireNumber((result as Record<string, unknown> | undefined)?.n);
};

// Returns the inserted row count (0 = the row was already there).
export const insertOwnDomainRow = (
  db: DatabaseSync,
  row: OwnDomainRow,
): number => {
  const result = db
    .prepare(
      'INSERT OR IGNORE INTO own_domains ' +
        '(level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      row.level,
      row.acct,
      row.user,
      row.profile,
      row.name,
      row.kind,
      row.action,
      row.comment,
    );
  return Number(result.changes);
};

// With only the key, every row of one own target is dropped (the
// delete lifecycles' in-transaction sweep). With name and kind given
// too, the delete narrows to one rule's rows, both actions (the part
// del-domain writes in the store).
// Returns the deleted row count.
export const deleteOwnDomainRows = (
  db: DatabaseSync,
  key: OwnDomainKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
): number => {
  const ruleSelector = validateOwnRuleSelector(name, kind);
  const { conditions, parameters } = buildOwnDomainKeyFilter(key);
  if (ruleSelector !== null) {
    conditions.push('name = ?', 'kind = ?');
    parameters.push(ruleSelector.name, ruleSelector.kind);
  }
  const result = db
    .prepare(`DELETE FROM own_domains WHERE ${conditions.join(' AND ')}`)
    .run(...parameters);
  return Number(result.changes);
};

// Replace the whole store content with the given row sets. Tests use
// this to seed the store. users is derived from the profile rows:
// every (acct, user) pair the profiles carry gets a users row.
export const replaceStoreRows = (db: DatabaseSync, rows: StoreRows): void => {
  const userPairs = new Map<string, UserRow>();
  for (const profileRow of rows.profiles) {
    userPairs.set(`${profileRow.acct}/${profileRow.user}`, {
      acct: profileRow.acct,
      user: profileRow.user,
    });
  }

  db.exec(
    'DELETE FROM profiles; DELETE FROM users; DELETE FROM accounts; ' +
      'DELETE FROM limits; DELETE FROM debug_expiries;',
  );

  const insertAccountStatement = db.prepare(
    'INSERT INTO accounts (id, contact, max_users, max_profiles) VALUES (?, ?, ?, ?)',
  );
  for (const accountRow of rows.accounts) {
    insertAccountStatement.run(
      accountRow.id,
      accountRow.contact,
      accountRow.maxUsers,
      accountRow.maxProfiles,
    );
  }

  const insertUserStatement = db.prepare(
    'INSERT INTO users (acct, user) VALUES (?, ?)',
  );
  for (const userRow of userPairs.values()) {
    insertUserStatement.run(userRow.acct, userRow.user);
  }

  const insertProfileStatement = db.prepare(
    'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const profileRow of rows.profiles) {
    insertProfileStatement.run(
      profileRow.acct,
      profileRow.user,
      profileRow.profile,
      profileRow.dl,
      profileRow.sni,
      profileRow.statsOff ? 1 : 0,
      profileRow.threatlogOff ? 1 : 0,
    );
  }

  const insertLimitStatement = db.prepare(
    'INSERT INTO limits (scope, acct, user, value) VALUES (?, ?, ?, ?)',
  );
  for (const limitRow of rows.limits) {
    insertLimitStatement.run(
      limitRow.scope,
      limitRow.acct,
      limitRow.user,
      limitRow.value,
    );
  }

  const insertDebugStatement = db.prepare(
    'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
  );
  for (const debugRow of rows.debug) {
    insertDebugStatement.run(debugRow.acct, debugRow.user, debugRow.epoch);
  }
};

// Read the store back in deterministic row order — seq order for the
// insertion-ordered tables, key order for limits.
export const loadStoreRows = (db: DatabaseSync): StoreRows => {
  const accounts = db
    .prepare(
      'SELECT id, contact, max_users, max_profiles FROM accounts ORDER BY seq',
    )
    .all()
    .map(parseAccountRow);

  const debug = listDebugRows(db);

  const profiles = db
    .prepare(
      'SELECT acct, user, profile, dl, sni, stats_off, threatlog_off ' +
        'FROM profiles ORDER BY seq',
    )
    .all()
    .map(parseProfileRow);

  return { accounts, debug, limits: listLimitRows(db), profiles };
};
