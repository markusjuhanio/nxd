// core/store/entities.ts — the business-entity table helpers:
// accounts, users+profiles, limits, debug_expiries, own_domains, plus
// the loadStoreRows/replaceStoreRows bulk swap. The row types and the
// store engine (openStore/withStore/readStore/snapshotStore) live in
// db.ts; the catalog tables' helpers in catalog.ts.
import type { DatabaseSync } from 'node:sqlite';

import { userKey } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  type AccountRow,
  type DebugRow,
  type LimitRow,
  type LimitScope,
  num,
  type OwnDomainRow,
  type ProfileRow,
  type StoreRows,
  txt,
  type UserRow,
} from './db.ts';

// accounts table helpers: the account row type is AccountRow;
// quota values stay exact text so '08' keeps its leading zero.
const accountRowOf = (r: Record<string, unknown>): AccountRow => {
  return {
    contact: txt(r.contact),
    id: txt(r.id),
    maxProfiles: txt(r.max_profiles),
    maxUsers: txt(r.max_users),
  };
};

export const listAccountRows = (db: DatabaseSync): AccountRow[] => {
  return db
    .prepare(
      'SELECT id, contact, max_users, max_profiles FROM accounts ORDER BY seq',
    )
    .all()
    .map(accountRowOf);
};

export const getAccountRow = (
  db: DatabaseSync,
  id: string,
): AccountRow | null => {
  const r = db
    .prepare(
      'SELECT id, contact, max_users, max_profiles FROM accounts WHERE id = ?',
    )
    .get(id);
  return r === undefined ? null : accountRowOf(r);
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
  const r = db
    .prepare('UPDATE accounts SET max_users = ?, max_profiles = ? WHERE id = ?')
    .run(maxUsers, maxProfiles, id);
  return Number(r.changes);
};

export const deleteAccountRow = (db: DatabaseSync, id: string): void => {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
};

// users + profiles table helpers: the writers' row access inside
// BEGIN IMMEDIATE transactions. Every lookup keys on the (acct, user)
// pair — a bare user name can exist under several accounts.
const userRowOf = (r: Record<string, unknown>): UserRow => {
  return { acct: txt(r.acct), user: txt(r.user) };
};

const profileRowOf = (r: Record<string, unknown>): ProfileRow => {
  return {
    acct: txt(r.acct),
    dl: txt(r.dl),
    profile: txt(r.profile),
    sni: txt(r.sni),
    statsOff: num(r.stats_off) === 1,
    threatlogOff: num(r.threatlog_off) === 1,
    user: txt(r.user),
  };
};

const PROFILE_SELECT =
  'SELECT acct, user, profile, dl, sni, stats_off, threatlog_off FROM profiles';

export const listUserRows = (db: DatabaseSync): UserRow[] => {
  return db
    .prepare('SELECT acct, user FROM users ORDER BY acct, user')
    .all()
    .map(userRowOf);
};

export const getUserRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
): UserRow | null => {
  const r = db
    .prepare('SELECT acct, user FROM users WHERE acct = ? AND user = ?')
    .get(acct, user);
  return r === undefined ? null : userRowOf(r);
};

export const insertUserRow = (db: DatabaseSync, row: UserRow): void => {
  db.prepare('INSERT INTO users (acct, user) VALUES (?, ?)').run(
    row.acct,
    row.user,
  );
};

// Deletes the users row only when its last profile is already gone —
// the users table is derived state, never left profile-less.
export const deleteUserRowIfProfileless = (
  db: DatabaseSync,
  acct: string,
  user: string,
): number => {
  const r = db
    .prepare(
      'DELETE FROM users WHERE acct = ? AND user = ? AND NOT EXISTS ' +
        '(SELECT 1 FROM profiles WHERE profiles.acct = users.acct ' +
        'AND profiles.user = users.user)',
    )
    .run(acct, user);
  return Number(r.changes);
};

export const getProfileRow = (
  db: DatabaseSync,
  acct: string,
  user: string,
  profile: string,
): ProfileRow | null => {
  const r = db
    .prepare(`${PROFILE_SELECT} WHERE acct = ? AND user = ? AND profile = ?`)
    .get(acct, user, profile);
  return r === undefined ? null : profileRowOf(r);
};

// All profile rows in seq order, or one user's when acct+user are
// given, or one account's when only acct is given.
export const listProfileRows = (
  db: DatabaseSync,
  acct?: string,
  user?: string,
): ProfileRow[] => {
  const conds: string[] = [];
  const args: string[] = [];
  if (acct !== undefined) {
    conds.push('acct = ?');
    args.push(acct);
  }
  if (user !== undefined) {
    conds.push('user = ?');
    args.push(user);
  }
  const where = conds.length === 0 ? '' : ` WHERE ${conds.join(' AND ')}`;
  const stmt = db.prepare(`${PROFILE_SELECT}${where} ORDER BY seq`);
  return stmt.all(...args).map(profileRowOf);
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
  const r = db
    .prepare('DELETE FROM profiles WHERE acct = ? AND user = ? AND profile = ?')
    .run(acct, user, profile);
  return Number(r.changes);
};

// Single-field rotate (dl/sni): the UPDATE runs only while the stored
// secret still equals expected. 0 changes means the row is gone or the
// secret already rotated; the caller checks which one happened.
export const setProfileField = (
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
  const r = db
    .prepare(
      `UPDATE profiles SET ${field} = ? WHERE acct = ? AND user = ? ` +
        `AND profile = ? AND ${field} = ?`,
    )
    .run(value, acct, user, profile, expected);
  return Number(r.changes);
};

// stats_off on every profile row of the user — 'on' clears the flag,
// 'off' sets it.
export const setProfileStats = (
  db: DatabaseSync,
  acct: string,
  user: string,
  off: boolean,
): number => {
  const r = db
    .prepare('UPDATE profiles SET stats_off = ? WHERE acct = ? AND user = ?')
    .run(off ? 1 : 0, acct, user);
  return Number(r.changes);
};

export const setProfileThreatlog = (
  db: DatabaseSync,
  acct: string,
  user: string,
  off: boolean,
): number => {
  const r = db
    .prepare(
      'UPDATE profiles SET threatlog_off = ? WHERE acct = ? AND user = ?',
    )
    .run(off ? 1 : 0, acct, user);
  return Number(r.changes);
};

// limitRowKey maps a LimitRow back to the flat key the readers use:
// '_ip' for the per-IP limit, '@<acct>' for the account limit,
// 'acct/user' for the per-user limit.
export const limitRowKey = (row: LimitRow): string => {
  if (row.scope === 'ip') {
    return '_ip';
  }
  if (row.scope === 'account') {
    return `@${row.acct}`;
  }
  return userKey(row.acct, row.user);
};

const limitRowOf = (r: Record<string, unknown>): LimitRow => {
  return {
    acct: txt(r.acct),
    scope: txt(r.scope) as LimitScope,
    user: txt(r.user),
    value: txt(r.value),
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
    .map(limitRowOf);
};

// Single-key limit writes for applyLimit: the value is stored exactly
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

const debugRowOf = (r: Record<string, unknown>): DebugRow => {
  return { acct: txt(r.acct), epoch: txt(r.epoch), user: txt(r.user) };
};

// debug_expiries rows in seq order; duplicate users keep every row,
// so a reader that uses the last row sees the newest one.
export const listDebugRows = (db: DatabaseSync): DebugRow[] => {
  return db
    .prepare('SELECT acct, user, epoch FROM debug_expiries ORDER BY seq')
    .all()
    .map(debugRowOf);
};

// debug_expiries table helpers: setDebug's row access inside BEGIN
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

const ownDomainRowOf = (r: Record<string, unknown>): OwnDomainRow => {
  return {
    acct: txt(r.acct),
    action: txt(r.action) as OwnDomainRow['action'],
    comment: txt(r.comment),
    kind: txt(r.kind) as OwnDomainRow['kind'],
    level: txt(r.level) as OwnDomainRow['level'],
    name: txt(r.name),
    profile: txt(r.profile),
    user: txt(r.user),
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
    .map(ownDomainRowOf);
};

// The (level, acct, user, profile) tuple own_domains rows key on —
// unused components are ''.
export interface OwnKey {
  acct: string;
  level: OwnDomainRow['level'];
  profile: string;
  user: string;
}

// name+kind narrow a count/delete to one rule's rows (both actions);
// either both or neither — giving only one of them is a caller bug.
const ownNameKind = (
  name: string | undefined,
  kind: OwnDomainRow['kind'] | undefined,
): { kind: OwnDomainRow['kind']; name: string } | null => {
  if ((name === undefined) !== (kind === undefined)) {
    throw new NxdError('invalid', 'name and kind must be given together');
  }
  return name === undefined || kind === undefined ? null : { kind, name };
};

const ownKeyConds = (key: OwnKey): { args: string[]; cond: string[] } => {
  return {
    args: [key.level, key.acct, key.user, key.profile],
    cond: ['level = ?', 'acct = ?', 'user = ?', 'profile = ?'],
  };
};

export const countOwnDomainRows = (
  db: DatabaseSync,
  key: OwnKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
  action?: OwnDomainRow['action'],
): number => {
  const nk = ownNameKind(name, kind);
  const { args, cond } = ownKeyConds(key);

  if (nk !== null) {
    cond.push('name = ?', 'kind = ?');
    args.push(nk.name, nk.kind);
  }

  // the rule cap's per-action count (user/account) passes action
  if (action !== undefined) {
    cond.push('action = ?');
    args.push(action);
  }

  const r = db
    .prepare(
      `SELECT count(*) AS n FROM own_domains WHERE ${cond.join(' AND ')}`,
    )
    .get(...args);
  return num((r as Record<string, unknown> | undefined)?.n);
};

// Returns the inserted row count (0 = the row was already there).
export const insertOwnDomainRow = (
  db: DatabaseSync,
  row: OwnDomainRow,
): number => {
  const r = db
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
  return Number(r.changes);
};

// With only the key, every row of one own target is dropped (the
// delete lifecycles' in-transaction sweep). With name and kind given
// too, the delete narrows to one rule's rows, both actions (the part
// del-domain writes in the store).
// Returns the deleted row count.
export const deleteOwnDomainRows = (
  db: DatabaseSync,
  key: OwnKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
): number => {
  const nk = ownNameKind(name, kind);
  const { args, cond } = ownKeyConds(key);
  if (nk !== null) {
    cond.push('name = ?', 'kind = ?');
    args.push(nk.name, nk.kind);
  }
  const r = db
    .prepare(`DELETE FROM own_domains WHERE ${cond.join(' AND ')}`)
    .run(...args);
  return Number(r.changes);
};

// Replace the whole store content with the given row sets. Tests use
// this to seed the store. users is derived from the profile rows:
// every (acct, user) pair the profiles carry gets a users row.
export const replaceStoreRows = (db: DatabaseSync, rows: StoreRows): void => {
  const pairs = new Map<string, UserRow>();
  for (const p of rows.profiles) {
    pairs.set(`${p.acct}/${p.user}`, { acct: p.acct, user: p.user });
  }

  db.exec(
    'DELETE FROM profiles; DELETE FROM users; DELETE FROM accounts; ' +
      'DELETE FROM limits; DELETE FROM debug_expiries;',
  );

  const insAcct = db.prepare(
    'INSERT INTO accounts (id, contact, max_users, max_profiles) VALUES (?, ?, ?, ?)',
  );
  for (const a of rows.accounts) {
    insAcct.run(a.id, a.contact, a.maxUsers, a.maxProfiles);
  }

  const insUser = db.prepare('INSERT INTO users (acct, user) VALUES (?, ?)');
  for (const u of pairs.values()) {
    insUser.run(u.acct, u.user);
  }

  const insProf = db.prepare(
    'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const p of rows.profiles) {
    insProf.run(
      p.acct,
      p.user,
      p.profile,
      p.dl,
      p.sni,
      p.statsOff ? 1 : 0,
      p.threatlogOff ? 1 : 0,
    );
  }

  const insLim = db.prepare(
    'INSERT INTO limits (scope, acct, user, value) VALUES (?, ?, ?, ?)',
  );
  for (const l of rows.limits) {
    insLim.run(l.scope, l.acct, l.user, l.value);
  }

  const insDbg = db.prepare(
    'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
  );
  for (const d of rows.debug) {
    insDbg.run(d.acct, d.user, d.epoch);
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
    .map(accountRowOf);

  const debug = listDebugRows(db);

  const profiles = db
    .prepare(
      'SELECT acct, user, profile, dl, sni, stats_off, threatlog_off ' +
        'FROM profiles ORDER BY seq',
    )
    .all()
    .map(profileRowOf);

  return { accounts, debug, limits: listLimitRows(db), profiles };
};
