// core/store/db.ts — the SQLite store for the DNS business data
// (roadmap item 2 task a, decision
// docs/plans/decisions/2026-11-19-data-source.md). openStore creates the
// data dir (711, traverse-only — dnsdist reads bundle/ below), opens the
// database WAL + foreign keys with a busy
// timeout, applies the schema and locks the files to 600 — ':memory:'
// skips every filesystem touch for tests. withStore wraps a callback in
// BEGIN IMMEDIATE … COMMIT/ROLLBACK: the cross-process write lock the
// old file writers never had. Busy errors surface as a clean NxdError.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { NxdError } from '../runtime/errors.ts';

// The store's row shapes (moved here from the deleted Lua-file parsers
// in C2-2 — they describe store rows, not file text). ProfileRow lost
// its ecs field with the ECS scheme and its path field at P7; StoreRows
// is the set replaceStoreRows/loadStoreRows swap wholesale (test
// seeding).
export interface AccountRow {
  contact: string;
  id: string;
  maxProfiles: string;
  maxUsers: string;
}

export interface DebugRow {
  epoch: string;
  user: string;
}

export interface LimitRow {
  key: string;
  value: string;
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

export interface SafesearchRow {
  ips: string;
  target: string;
}

export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  profiles: ProfileRow[];
}

export const STORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  contact TEXT NOT NULL,
  max_users TEXT NOT NULL,
  max_profiles TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_id ON accounts (id);
CREATE TABLE IF NOT EXISTS users (
  user TEXT PRIMARY KEY,
  acct TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users (user),
  profile TEXT NOT NULL,
  dl TEXT NOT NULL,
  sni TEXT NOT NULL,
  acct TEXT NOT NULL,
  stats_off INTEGER NOT NULL,
  threatlog_off INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_user_profile ON profiles (user, profile);
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS debug_expiries (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS own_domains (
  level TEXT NOT NULL,
  target TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS own_domains_key ON own_domains (level, target, name, kind, action);
CREATE TABLE IF NOT EXISTS lists (
  url TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  last_ok TEXT NOT NULL,
  name_count INTEGER NOT NULL,
  last_error TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS safesearch (
  target TEXT PRIMARY KEY,
  ips TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_entries (
  host TEXT PRIMARY KEY,
  brand_key TEXT NOT NULL,
  state TEXT NOT NULL,
  source TEXT NOT NULL,
  first_seen_ms INTEGER NOT NULL,
  validated_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  session_id TEXT NOT NULL
);
`;

const BUSY_TIMEOUT_MS = 5000;
const SQLITE_BUSY = 5;

export const openStore = (
  path: string,
  opts?: { timeout?: number },
): DatabaseSync => {
  const memory = path === ':memory:';
  if (!memory) {
    const dir = dirname(path);
    // 0711: traverse-only for non-root — dnsdist (_dnsdist) must reach
    // bundle/ below while the store files themselves stay 0600 root.
    mkdirSync(dir, { mode: 0o711, recursive: true });
    chmodSync(dir, 0o711);
  }
  const db = new DatabaseSync(path, {
    timeout: opts?.timeout ?? BUSY_TIMEOUT_MS,
  });
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(STORE_SCHEMA);
  // C2-2 + P7: profiles.ecs and profiles.path are gone. CREATE TABLE
  // IF NOT EXISTS leaves the columns in stores created before the
  // schema change, so drop them explicitly — one-way, dead data.
  for (const col of ['ecs', 'path']) {
    const has = db
      .prepare("SELECT name FROM pragma_table_info('profiles') WHERE name = ?")
      .get(col);
    if (has !== undefined) {
      db.exec(`ALTER TABLE profiles DROP COLUMN ${col}`);
    }
  }
  const hasThreatlogOff = db
    .prepare("SELECT name FROM pragma_table_info('profiles') WHERE name = ?")
    .get('threatlog_off');
  if (hasThreatlogOff === undefined) {
    db.exec(
      'ALTER TABLE profiles ADD COLUMN threatlog_off INTEGER NOT NULL DEFAULT 0',
    );
  }
  // 6d-1 renames: the entries table shipped as scam_entries, became
  // block_entries, now scan_entries. CREATE TABLE IF NOT EXISTS above
  // already made the new (empty) table, so copy legacy rows across and
  // drop the old tables — rows (the owner's example.com test entry)
  // survive; INSERT OR IGNORE keeps a same-host row already present.
  for (const old of ['block_entries', 'scam_entries']) {
    const hasOld = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      )
      .get(old);
    if (hasOld !== undefined) {
      db.exec(
        `INSERT OR IGNORE INTO scan_entries SELECT * FROM ${old}; ` +
          `DROP TABLE ${old};`,
      );
    }
  }
  // Orphan sweep: own_domains rows whose target has no entity row are
  // dead data too (deletes before the in-transaction drops, hand SQL).
  // level→target mapping: account → accounts.id, user → users.user,
  // profile → user+'/'+profile (ownStoreKey's shapes). Unknown levels
  // go the same way — one-way, on every open. Skipped on a busy store:
  // the DELETE needs the write lock, and a failed open would break
  // readStore's WAL reads — the next open retries.
  try {
    db.exec(
      'DELETE FROM own_domains WHERE ' +
        "level NOT IN ('account', 'user', 'profile') OR " +
        "(level = 'account' AND NOT EXISTS " +
        '(SELECT 1 FROM accounts WHERE accounts.id = own_domains.target)) OR ' +
        "(level = 'user' AND NOT EXISTS " +
        '(SELECT 1 FROM users WHERE users.user = own_domains.target)) OR ' +
        "(level = 'profile' AND NOT EXISTS " +
        "(SELECT 1 FROM profiles WHERE profiles.user || '/' || profiles.profile = own_domains.target))",
    );
  } catch (err) {
    if (!isBusy(err)) {
      throw err;
    }
  }
  if (!memory) {
    // SQLite creates the db and its -wal/-shm side files 0644 & ~umask;
    // the store is root-only business data → 600 on all of them.
    for (const suffix of ['', '-shm', '-wal']) {
      const p = `${path}${suffix}`;
      if (existsSync(p)) {
        chmodSync(p, 0o600);
      }
    }
  }
  return db;
};

// A consistent snapshot of the store for backups (roadmap 2b1):
// node:sqlite's online backup API produces a single clean file even
// while the source is WAL. A missing source is an error — the caller
// decides absent vs failed; a missing dest parent is the caller's job
// too. The snapshot holds all business data → 600 (backup() lands the
// dest at the default umask).
export const snapshotStore = async (
  src: string,
  dest: string,
): Promise<void> => {
  if (!existsSync(src)) {
    throw new NxdError('not-found', `store snapshot source missing: ${src}`);
  }
  const db = new DatabaseSync(src);
  try {
    await backup(db, dest);
  } finally {
    db.close();
  }
  chmodSync(dest, 0o600);
};

const isBusy = (err: unknown): boolean => {
  if (!(err instanceof Error)) {
    return false;
  }
  const code = (err as { errcode?: unknown }).errcode;
  return typeof code === 'number' && (code & 0xff) === SQLITE_BUSY;
};

export const withStore = async <T>(
  db: DatabaseSync,
  fn: (db: DatabaseSync) => T | Promise<T>,
): Promise<T> => {
  try {
    db.exec('BEGIN IMMEDIATE');
    const out = await fn(db);
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    if (isBusy(err)) {
      throw new NxdError('failed', 'data store is busy, try again');
    }
    throw err;
  }
};

const txt = (v: unknown): string => {
  if (typeof v !== 'string') {
    throw new NxdError('failed', 'store returned a non-text value');
  }
  return v;
};

const num = (v: unknown): number => {
  if (typeof v !== 'number') {
    throw new NxdError('failed', 'store returned a non-number value');
  }
  return v;
};

// Replace the whole store content with the imported row sets (the import
// tool's only write shape so far). users is derived from the profile
// rows: every row of a user must agree on acct, else the file was
// hand-edited inconsistently and the import stops.
export const replaceStoreRows = (db: DatabaseSync, rows: StoreRows): void => {
  const acctByUser = new Map<string, string>();
  for (const p of rows.profiles) {
    const prev = acctByUser.get(p.user);
    if (prev !== undefined && prev !== p.acct) {
      throw new NxdError(
        'invalid',
        `user ${p.user} has inconsistent acct across profiles`,
      );
    }
    acctByUser.set(p.user, p.acct);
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
  const insUser = db.prepare('INSERT INTO users (user, acct) VALUES (?, ?)');
  for (const [user, acct] of acctByUser) {
    insUser.run(user, acct);
  }
  const insProf = db.prepare(
    'INSERT INTO profiles (user, profile, dl, sni, acct, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const p of rows.profiles) {
    insProf.run(
      p.user,
      p.profile,
      p.dl,
      p.sni,
      p.acct,
      p.statsOff ? 1 : 0,
      p.threatlogOff ? 1 : 0,
    );
  }
  const insLim = db.prepare('INSERT INTO limits (key, value) VALUES (?, ?)');
  for (const l of rows.limits) {
    insLim.run(l.key, l.value);
  }
  const insDbg = db.prepare(
    'INSERT INTO debug_expiries (user, epoch) VALUES (?, ?)',
  );
  for (const d of rows.debug) {
    insDbg.run(d.user, d.epoch);
  }
};

const limitRowOf = (r: Record<string, unknown>): LimitRow => {
  return { key: txt(r.key), value: txt(r.value) };
};

// limits table helper (roadmap 2 b3-1): key order like loadStoreRows —
// the rate-limit read mode prints sorted keys anyway.
export const listLimitRows = (db: DatabaseSync): LimitRow[] => {
  return db
    .prepare('SELECT key, value FROM limits ORDER BY key')
    .all()
    .map(limitRowOf);
};

const debugRowOf = (r: Record<string, unknown>): DebugRow => {
  return { epoch: txt(r.epoch), user: txt(r.user) };
};

// debug_expiries rows in seq order; duplicate users keep every row so a
// last-in-seq-wins reader matches the old file's Lua-table semantics
// (roadmap 2 b3-2).
export const listDebugRows = (db: DatabaseSync): DebugRow[] => {
  return db
    .prepare('SELECT user, epoch FROM debug_expiries ORDER BY seq')
    .all()
    .map(debugRowOf);
};

// Read the store back as the same row sets the parsers produce — seq
// order for the file-ordered tables, key order for limits (the renderer
// sorts anyway; this keeps the validation compare deterministic).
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
      'SELECT user, profile, dl, sni, acct, stats_off, threatlog_off ' +
        'FROM profiles ORDER BY seq',
    )
    .all()
    .map(profileRowOf);
  return { accounts, debug, limits: listLimitRows(db), profiles };
};

// Single-key limit writes for applyLimit (roadmap 2b2): the value is
// stored verbatim so '08' keeps its leading zero like the file did.
export const setLimitRow = (
  db: DatabaseSync,
  key: string,
  value: string,
): void => {
  db.prepare('INSERT OR REPLACE INTO limits (key, value) VALUES (?, ?)').run(
    key,
    value,
  );
};

export const deleteLimitRow = (db: DatabaseSync, key: string): void => {
  db.prepare('DELETE FROM limits WHERE key = ?').run(key);
};

// Read helper for the store's readers (roadmap 2 b2-2): opens the db,
// runs fn, closes. A missing file returns null so callers degrade like
// a missing Lua data file did (an empty set) — openStore is never
// reached, so a read never creates the database.
export const readStore = <T>(
  path: string,
  fn: (db: DatabaseSync) => T,
): T | null => {
  if (!existsSync(path)) {
    return null;
  }
  const db = openStore(path);
  try {
    return fn(db);
  } finally {
    db.close();
  }
};

const accountRowOf = (r: Record<string, unknown>): AccountRow => {
  return {
    contact: txt(r.contact),
    id: txt(r.id),
    maxProfiles: txt(r.max_profiles),
    maxUsers: txt(r.max_users),
  };
};

// accounts table helpers (roadmap 2 b2-2): the account row shape reuses
// AccountRow; quota values stay verbatim text so '08' keeps its leading
// zero like the Lua field did.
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

// users + profiles table helpers (roadmap 2 b2-3): the writers' row
// access inside BEGIN IMMEDIATE transactions. UserRow is the users
// table's {user, acct} pair — the shape resolveUser consumes.
export interface UserRow {
  acct: string;
  user: string;
}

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
  'SELECT user, profile, dl, sni, acct, stats_off, threatlog_off FROM profiles';

export const listUserRows = (db: DatabaseSync): UserRow[] => {
  return db
    .prepare('SELECT user, acct FROM users ORDER BY user')
    .all()
    .map(userRowOf);
};

export const getUserRow = (db: DatabaseSync, user: string): UserRow | null => {
  const r = db.prepare('SELECT user, acct FROM users WHERE user = ?').get(user);
  return r === undefined ? null : userRowOf(r);
};

export const insertUserRow = (db: DatabaseSync, row: UserRow): void => {
  db.prepare('INSERT INTO users (user, acct) VALUES (?, ?)').run(
    row.user,
    row.acct,
  );
};

// Deletes the users row only when its last profile is already gone —
// the users table is derived state, never left profile-less.
export const deleteUserRowIfProfileless = (
  db: DatabaseSync,
  user: string,
): number => {
  const r = db
    .prepare(
      'DELETE FROM users WHERE user = ? AND NOT EXISTS ' +
        '(SELECT 1 FROM profiles WHERE profiles.user = users.user)',
    )
    .run(user);
  return Number(r.changes);
};

export const getProfileRow = (
  db: DatabaseSync,
  user: string,
  profile: string,
): ProfileRow | null => {
  const r = db
    .prepare(`${PROFILE_SELECT} WHERE user = ? AND profile = ?`)
    .get(user, profile);
  return r === undefined ? null : profileRowOf(r);
};

// All profile rows in seq (file) order, or one user's when user is given.
export const listProfileRows = (
  db: DatabaseSync,
  user?: string,
): ProfileRow[] => {
  const stmt = db.prepare(
    user === undefined
      ? `${PROFILE_SELECT} ORDER BY seq`
      : `${PROFILE_SELECT} WHERE user = ? ORDER BY seq`,
  );
  return (user === undefined ? stmt.all() : stmt.all(user)).map(profileRowOf);
};

export const insertProfileRow = (db: DatabaseSync, row: ProfileRow): void => {
  db.prepare(
    'INSERT INTO profiles (user, profile, dl, sni, acct, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    row.user,
    row.profile,
    row.dl,
    row.sni,
    row.acct,
    row.statsOff ? 1 : 0,
    row.threatlogOff ? 1 : 0,
  );
};

export const deleteProfileRows = (
  db: DatabaseSync,
  user: string,
  profile: string,
): number => {
  const r = db
    .prepare('DELETE FROM profiles WHERE user = ? AND profile = ?')
    .run(user, profile);
  return Number(r.changes);
};

// Single-field rotate (dl/sni — the path column is gone since P7): the
// UPDATE only lands while the stored secret still
// equals expected — 0 changes means the row is gone or the secret
// already rotated, and the caller disambiguates.
export const setProfileField = (
  db: DatabaseSync,
  user: string,
  profile: string,
  field: 'dl' | 'sni',
  expected: string,
  value: string,
): number => {
  // the column name is interpolated into the UPDATE — whitelist it
  // (runtime-checked too: JS callers bypass the union type)
  if (!['dl', 'sni'].includes(field)) {
    throw new NxdError('invalid', `unknown profile field: ${field}`);
  }
  const r = db
    .prepare(
      `UPDATE profiles SET ${field} = ? WHERE user = ? AND profile = ? ` +
        `AND ${field} = ?`,
    )
    .run(value, user, profile, expected);
  return Number(r.changes);
};

// stats_off on every profile row of the user — 'on' clears the flag,
// 'off' sets it (the old users.lua gained/lost stats=false).
export const setProfileStats = (
  db: DatabaseSync,
  user: string,
  off: boolean,
): number => {
  const r = db
    .prepare('UPDATE profiles SET stats_off = ? WHERE user = ?')
    .run(off ? 1 : 0, user);
  return Number(r.changes);
};

export const setProfileThreatlog = (
  db: DatabaseSync,
  user: string,
  off: boolean,
): number => {
  const r = db
    .prepare('UPDATE profiles SET threatlog_off = ? WHERE user = ?')
    .run(off ? 1 : 0, user);
  return Number(r.changes);
};

// debug_expiries table helpers (roadmap 2 b2-4): setDebug's row access
// inside BEGIN IMMEDIATE. epoch stays verbatim text like the Lua field;
// the CAST keeps the expired-row sweep numeric like bash's [ ] compare —
// drops the target user's rows (duplicates collapse like the old file
// rewrite) and every expired row, the old keep-filter's complement.
export const deleteDebugRows = (
  db: DatabaseSync,
  user: string,
  nowSec: number,
): void => {
  db.prepare(
    'DELETE FROM debug_expiries WHERE user = ? OR CAST(epoch AS INTEGER) <= ?',
  ).run(user, nowSec);
};

export const insertDebugRow = (
  db: DatabaseSync,
  user: string,
  epoch: string,
): void => {
  db.prepare('INSERT INTO debug_expiries (user, epoch) VALUES (?, ?)').run(
    user,
    epoch,
  );
};

// own_domains table (roadmap 2b A2): the own-domain rule set — the
// Pi-hole group scheme's replacement, the only rule store since C2-1.
// level/target mirror the old own-group scheme — profile 'user/profile',
// user 'user', account 'account'. kind 'regex' is the canonical
// own_parse shape (\\.|^)name$ — name and below. The UNIQUE index
// allows an allow+deny pair on the same name/kind but collapses exact
// duplicates.
export type OwnDomainAction = 'allow' | 'deny';
export type OwnDomainKind = 'exact' | 'regex';
export type OwnDomainLevel = 'account' | 'profile' | 'user';

export interface OwnDomainRow {
  action: OwnDomainAction;
  comment: string;
  kind: OwnDomainKind;
  level: OwnDomainLevel;
  name: string;
  target: string;
}

const ownDomainRowOf = (r: Record<string, unknown>): OwnDomainRow => {
  return {
    action: txt(r.action) as OwnDomainRow['action'],
    comment: txt(r.comment),
    kind: txt(r.kind) as OwnDomainRow['kind'],
    level: txt(r.level) as OwnDomainRow['level'],
    name: txt(r.name),
    target: txt(r.target),
  };
};

const OWN_DOMAIN_SELECT =
  'SELECT level, target, name, kind, action, comment FROM own_domains';

// own_domains rows in the UNIQUE key's order — the deterministic view
// the importer, the dual-write tests and later readers share.
export const listOwnDomainRows = (db: DatabaseSync): OwnDomainRow[] => {
  return db
    .prepare(`${OWN_DOMAIN_SELECT} ORDER BY level, target, name, kind, action`)
    .all()
    .map(ownDomainRowOf);
};

// name+kind narrow a count/delete to one rule's rows (both actions);
// either both or neither — a lone half is a caller bug.
const ownNameKind = (
  name: string | undefined,
  kind: OwnDomainRow['kind'] | undefined,
): { kind: OwnDomainRow['kind']; name: string } | null => {
  if ((name === undefined) !== (kind === undefined)) {
    throw new NxdError('invalid', 'name and kind must be given together');
  }
  return name === undefined || kind === undefined ? null : { kind, name };
};

export const countOwnDomainRows = (
  db: DatabaseSync,
  level: OwnDomainRow['level'],
  target: string,
  name?: string,
  kind?: OwnDomainRow['kind'],
  action?: OwnDomainRow['action'],
): number => {
  const nk = ownNameKind(name, kind);
  const cond = ['level = ?', 'target = ?'];
  const args: string[] = [level, target];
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
      'INSERT OR IGNORE INTO own_domains (level, target, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(row.level, row.target, row.name, row.kind, row.action, row.comment);
  return Number(r.changes);
};

// level+target drops every row of one own target (the delete
// lifecycles' in-transaction sweep); name+kind narrows to one rule's
// both actions (del-domain's store half).
// Returns the deleted row count.
export const deleteOwnDomainRows = (
  db: DatabaseSync,
  level: OwnDomainRow['level'],
  target: string,
  name?: string,
  kind?: OwnDomainRow['kind'],
): number => {
  const nk = ownNameKind(name, kind);
  const r =
    nk === null
      ? db
          .prepare('DELETE FROM own_domains WHERE level = ? AND target = ?')
          .run(level, target)
      : db
          .prepare(
            'DELETE FROM own_domains WHERE level = ? AND target = ? AND name = ? AND kind = ?',
          )
          .run(level, target, nk.name, nk.kind);
  return Number(r.changes);
};

// lists table (roadmap 2b A3): the blocklist catalog the fetcher
// maintains — url + category synced from LIST_SOURCES by lists-update,
// last_ok (epoch seconds as text, '0' = never fetched), name_count and
// last_error from the same run. check's listsStatus reads the same
// status columns → writer and reader change together.
export type ListCategory =
  | 'ads'
  | 'adult'
  | 'bypass'
  | 'dyndns'
  | 'gambling'
  | 'nosafesearch'
  | 'piracy'
  | 'threat';

export interface ListRow {
  category: ListCategory;
  lastError: string;
  lastOk: string; // epoch seconds as text; '0' = never fetched ok
  nameCount: number;
  url: string;
}

const listRowOf = (r: Record<string, unknown>): ListRow => {
  return {
    category: txt(r.category) as ListCategory,
    lastError: txt(r.last_error),
    lastOk: txt(r.last_ok),
    nameCount: num(r.name_count),
    url: txt(r.url),
  };
};

export const listListRows = (db: DatabaseSync): ListRow[] => {
  return db
    .prepare(
      'SELECT url, category, last_ok, name_count, last_error FROM lists ' +
        'ORDER BY url',
    )
    .all()
    .map(listRowOf);
};

// Whole-table swap: lists is rebuilt in one transaction and the
// status columns reset ('0', 0, '') until the next lists-update run.
// Test seeding uses it; production rows come from syncListRows.
export const replaceListRows = (
  db: DatabaseSync,
  rows: { category: ListCategory; url: string }[],
): void => {
  db.exec('DELETE FROM lists;');
  const ins = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const row of rows) {
    ins.run(row.url, row.category);
  }
};

// lists-update's catalog sync: the table's url→category map is made
// equal to the source catalog — missing urls are inserted with a fresh
// status, urls that left the catalog are deleted, a changed category
// is updated. Retained rows keep last_ok/name_count/last_error.
export const syncListRows = (
  db: DatabaseSync,
  sources: ReadonlyMap<string, ListCategory>,
): void => {
  const del = db.prepare('DELETE FROM lists WHERE url = ?');
  const upd = db.prepare('UPDATE lists SET category = ? WHERE url = ?');
  const have = new Set<string>();
  for (const r of listListRows(db)) {
    const cat = sources.get(r.url);
    if (cat === undefined) {
      del.run(r.url);
    } else {
      have.add(r.url);
      if (cat !== r.category) {
        upd.run(cat, r.url);
      }
    }
  }
  const ins = db.prepare(
    'INSERT INTO lists (url, category, last_ok, name_count, last_error) ' +
      "VALUES (?, ?, '0', 0, '')",
  );
  for (const [url, category] of sources) {
    if (!have.has(url)) {
      ins.run(url, category);
    }
  }
};

// One list's fetch outcome after a lists-update run.
export const setListStatus = (
  db: DatabaseSync,
  url: string,
  st: { lastError: string; lastOk: string; nameCount: number },
): void => {
  db.prepare(
    'UPDATE lists SET last_ok = ?, name_count = ?, last_error = ? WHERE url = ?',
  ).run(st.lastOk, st.nameCount, st.lastError, url);
};

const safesearchRowOf = (r: Record<string, unknown>): SafesearchRow => {
  return { ips: txt(r.ips), target: txt(r.target) };
};

// safesearch table helpers (roadmap 4d D2): the resolved SafeSearch
// addresses safesearch-update writes and configCdbEntries/getWhy read.
// The ips column is the comma-joined sorted address list verbatim — the
// same string the `safe/<target>` cdb value carries.
export const listSafesearchRows = (db: DatabaseSync): SafesearchRow[] => {
  return db
    .prepare('SELECT target, ips FROM safesearch ORDER BY target')
    .all()
    .map(safesearchRowOf);
};

// Whole-table swap: the hourly refresh rewrites the resolved address
// set in one transaction (the replaceListRows shape).
export const replaceSafesearchRows = (
  db: DatabaseSync,
  rows: SafesearchRow[],
): void => {
  db.exec('DELETE FROM safesearch;');
  const ins = db.prepare('INSERT INTO safesearch (target, ips) VALUES (?, ?)');
  for (const row of rows) {
    ins.run(row.target, row.ips);
  }
};

// scan_entries table (roadmap 6d-1; shipped as scam_entries, renamed
// block_entries then scan_entries 2026-11-28): validated temporary
// blocks the blocklistEntries generator emits as threat-category
// records. state
// 'active' rows with expires_ms in the future block; 'expired' is the
// sweep's mark, 'closed' the remove/revalidation-reject end state.
// Times are epoch milliseconds as INTEGER — the scamwatch queue's
// _ms convention, not debug_expiries' epoch-seconds text.
export type ScanEntrySource = 'manual' | 'scan';
export type ScanEntryState = 'active' | 'closed' | 'expired';

export interface ScanEntryRow {
  brandKey: string;
  expiresMs: number;
  firstSeenMs: number;
  host: string;
  sessionId: string;
  source: ScanEntrySource;
  state: ScanEntryState;
  validatedMs: number;
}

const scanEntryRowOf = (r: Record<string, unknown>): ScanEntryRow => {
  return {
    brandKey: txt(r.brand_key),
    expiresMs: num(r.expires_ms),
    firstSeenMs: num(r.first_seen_ms),
    host: txt(r.host),
    sessionId: txt(r.session_id),
    source: txt(r.source) as ScanEntrySource,
    state: txt(r.state) as ScanEntryState,
    validatedMs: num(r.validated_ms),
  };
};

const SCAN_ENTRY_SELECT =
  'SELECT host, brand_key, state, source, first_seen_ms, validated_ms, ' +
  'expires_ms, session_id FROM scan_entries';

export const listScanEntryRows = (db: DatabaseSync): ScanEntryRow[] => {
  return db
    .prepare(`${SCAN_ENTRY_SELECT} ORDER BY host`)
    .all()
    .map(scanEntryRowOf);
};

// The generator's read: only rows that may block right now.
export const listActiveScanEntryRows = (
  db: DatabaseSync,
  nowMs: number,
): ScanEntryRow[] => {
  return db
    .prepare(
      `${SCAN_ENTRY_SELECT} WHERE state = 'active' AND expires_ms > ? ` +
        'ORDER BY host',
    )
    .all(nowMs)
    .map(scanEntryRowOf);
};

// Add/extend: a fresh validation always lands state='active' with the
// new expiry; first_seen_ms survives a re-add (ON CONFLICT keeps the
// original sighting, like a first report).
export const upsertScanEntryRow = (
  db: DatabaseSync,
  row: ScanEntryRow,
): void => {
  db.prepare(
    'INSERT INTO scan_entries (host, brand_key, state, source, ' +
      'first_seen_ms, validated_ms, expires_ms, session_id) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(host) DO UPDATE SET brand_key = excluded.brand_key, ' +
      "state = 'active', source = excluded.source, " +
      'validated_ms = excluded.validated_ms, expires_ms = excluded.expires_ms, ' +
      'session_id = excluded.session_id',
  ).run(
    row.host,
    row.brandKey,
    row.state,
    row.source,
    row.firstSeenMs,
    row.validatedMs,
    row.expiresMs,
    row.sessionId,
  );
};

// Returns the affected row count (0 = no live entry to close).
export const closeScanEntryRow = (db: DatabaseSync, host: string): number => {
  const r = db
    .prepare(
      "UPDATE scan_entries SET state = 'closed' WHERE host = ? " +
        "AND state != 'closed'",
    )
    .run(host);
  return Number(r.changes);
};

// The sweep's write half: active rows past expiry become 'expired'.
// Returns the flipped row count.
export const expireScanEntryRows = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const r = db
    .prepare(
      "UPDATE scan_entries SET state = 'expired' WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .run(nowMs);
  return Number(r.changes);
};

// The sweep's cheap read: how many active rows are already past expiry.
export const countExpiredScanEntries = (
  db: DatabaseSync,
  nowMs: number,
): number => {
  const r = db
    .prepare(
      "SELECT count(*) AS n FROM scan_entries WHERE state = 'active' " +
        'AND expires_ms <= ?',
    )
    .get(nowMs);
  return num((r as Record<string, unknown> | undefined)?.n);
};
