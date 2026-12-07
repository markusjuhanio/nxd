// The SQLite store engine for the DNS business data, plus the row
// types every table helper shares. openStore creates the data dir with
// mode 711 (traverse-only — dnsdist reads bundle/ below it), opens the
// database with WAL mode, foreign keys and a busy timeout, applies the
// schema and locks the files down to mode 600. ':memory:' skips every
// filesystem touch, for tests. withStore wraps a callback in BEGIN
// IMMEDIATE … COMMIT/ROLLBACK: that is the cross-process write lock.
// Busy errors surface as a clean NxdError. entities.ts holds the
// accounts/users/profiles/limits/debug_expiries/own_domains table
// helpers and the bulk row swap; catalog.ts the
// lists/safesearch/scan_entries helpers.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import {
  isValidAccountId,
  isValidName,
  isValidUserName,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';

// The store's row types. StoreRows is the set
// replaceStoreRows/loadStoreRows replace as a whole (test seeding).
export interface AccountRow {
  contact: string;
  id: string;
  maxProfiles: string;
  maxUsers: string;
}

export interface DebugRow {
  acct: string;
  epoch: string;
  user: string;
}

// limits table: scope 'ip' is the per-IP limit ('_' components),
// 'account' the @<acct> shared limit, 'user' the per-user limit —
// unused components stay ''.
export type LimitScope = 'account' | 'ip' | 'user';

export interface LimitRow {
  acct: string;
  scope: LimitScope;
  user: string;
  value: string;
}

// lists table: the blocklist catalog the fetcher
// maintains — url + category synced from LIST_SOURCES by lists-update,
// last_ok (epoch seconds as text, '0' = never fetched), name_count and
// last_error from the same run. check's listsStatus reads the same
// status columns, so writer and reader must change together.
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

// own_domains table: the own-domain rule set. level is 'profile'
// (acct+user+profile set), 'user' (acct+user set, profile '') or
// 'account' (acct set, user/profile ''). kind 'regex' is the
// (\.|^)name$ shape — name and below. The UNIQUE index allows an
// allow+deny pair on the same name/kind but collapses exact duplicates.
export type OwnDomainAction = 'allow' | 'deny';
export type OwnDomainKind = 'exact' | 'regex';
export type OwnDomainLevel = 'account' | 'profile' | 'user';

export interface OwnDomainRow {
  acct: string;
  action: OwnDomainAction;
  comment: string;
  kind: OwnDomainKind;
  level: OwnDomainLevel;
  name: string;
  profile: string;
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

export interface SafesearchRow {
  ips: string;
  target: string;
}

// scan_entries table: validated temporary blocks the blocklistEntries
// generator emits as threat-category records. Rows in state 'active'
// whose expires_ms is in the future block; 'expired' is the sweep's mark
// after expiry, and 'closed' is the state set by removal or a rejected
// revalidation, which scan publishing does not revive.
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

export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  profiles: ProfileRow[];
}

// UserRow is the users table's {user, acct} pair — the shape
// resolveUser consumes.
export interface UserRow {
  acct: string;
  user: string;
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
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  PRIMARY KEY (acct, user)
);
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
CREATE TABLE IF NOT EXISTS limits (
  scope TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  value TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS limits_scope_acct_user ON limits (scope, acct, user);
CREATE TABLE IF NOT EXISTS debug_expiries (
  seq INTEGER PRIMARY KEY,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS own_domains (
  level TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  profile TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS own_domains_key ON own_domains (level, acct, user, profile, name, kind, action);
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

// One legacy row -> its (acct, name) pair, or null when the id is
// not a canonical composite that lands on a migrated user.
const splitLegacyUser = (
  oldId: string,
  users: ReadonlySet<string>,
): { acct: string; user: string } | null => {
  const i = oldId.indexOf('_');
  if (i <= 0) {
    return null;
  }
  const acct = oldId.slice(0, i);
  const user = oldId.slice(i + 1);
  if (!isValidAccountId(acct) || !isValidUserName(user)) {
    return null;
  }
  return users.has(`${acct}/${user}`) ? { acct, user } : null;
};

// The one-time account/user split: reads the four legacy tables,
// validates and transforms every row in JS, drops the five old
// tables, recreates the schema and inserts the new rows — all inside
// BEGIN IMMEDIATE, so a failure rolls back before any drop commits.
// Profiles are authoritative: users rows are re-derived from them and
// every composite id must be the canonical "<acct>_<name>" of its own
// acct column. References that cannot resolve fail the migration —
// except debug_expiries rows, which are dead data and drop silently.
const migrateLegacyStore = (db: DatabaseSync): void => {
  db.exec('BEGIN IMMEDIATE');
  try {
    // A store so old it lacks one of the five tables still migrates:
    // a missing table reads as an empty row set. profiles' column
    // fixups only run when the table exists.
    const hasTable = (name: string): boolean => {
      return (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
          )
          .get(name) !== undefined
      );
    };

    // Bring the old profiles table to the common column set the read
    // below expects: drop the dead ecs/path columns, add
    // threatlog_off when the store predates it (old rows get 0).
    if (hasTable('profiles')) {
      for (const col of ['ecs', 'path']) {
        const has = db
          .prepare(
            "SELECT name FROM pragma_table_info('profiles') WHERE name = ?",
          )
          .get(col);
        if (has !== undefined) {
          db.exec(`ALTER TABLE profiles DROP COLUMN ${col}`);
        }
      }
      const hasTlo = db
        .prepare(
          "SELECT name FROM pragma_table_info('profiles') WHERE name = 'threatlog_off'",
        )
        .get();
      if (hasTlo === undefined) {
        db.exec(
          'ALTER TABLE profiles ADD COLUMN threatlog_off INTEGER NOT NULL DEFAULT 0',
        );
      }
    }

    const profs = (
      hasTable('profiles')
        ? db
            .prepare(
              'SELECT user, profile, dl, sni, acct, stats_off, threatlog_off ' +
                'FROM profiles ORDER BY seq',
            )
            .all()
        : []
    ) as Record<string, unknown>[];
    const lims = (
      hasTable('limits')
        ? db.prepare('SELECT key, value FROM limits ORDER BY key').all()
        : []
    ) as Record<string, unknown>[];
    const dbg = (
      hasTable('debug_expiries')
        ? db
            .prepare('SELECT user, epoch FROM debug_expiries ORDER BY seq')
            .all()
        : []
    ) as Record<string, unknown>[];
    const own = (
      hasTable('own_domains')
        ? db
            .prepare(
              'SELECT level, target, name, kind, action, comment FROM own_domains',
            )
            .all()
        : []
    ) as Record<string, unknown>[];

    const fail = (what: string): never => {
      throw new NxdError('failed', `store migration: ${what}`);
    };

    // Validate and split the profile rows; the users set is derived
    // from them, so it doubles as the reference-resolution target.
    const users = new Set<string>();
    const oldToPair = new Map<string, { acct: string; user: string }>();
    const newProfs: {
      acct: string;
      dl: string;
      profile: string;
      sni: string;
      statsOff: boolean;
      threatlogOff: boolean;
      user: string;
    }[] = [];
    const profKeys = new Set<string>();

    for (const r of profs) {
      const oldUser = txt(r.user);
      const acct = txt(r.acct);
      const profile = txt(r.profile);
      const dl = txt(r.dl);
      const sni = txt(r.sni);
      const statsOff = num(r.stats_off) === 1;
      const threatlogOff = num(r.threatlog_off) === 1;

      if (!isValidAccountId(acct)) {
        fail(`bad account id in profiles: ${acct}`);
      }
      if (!isValidName(profile)) {
        fail(`bad profile name in profiles: ${profile}`);
      }
      // Canonical composite: "<acct>_<name>" where the prefix IS the
      // row's own acct column and the name passes isValidUserName (no
      // underscores, so the split is unambiguous).
      const prefix = `${acct}_`;
      if (!oldUser.startsWith(prefix)) {
        fail(`non-canonical user id in profiles: ${oldUser}`);
      }
      const name = oldUser.slice(prefix.length);
      if (!isValidUserName(name)) {
        fail(`bad user name in profiles: ${oldUser}`);
      }

      users.add(`${acct}/${name}`);
      oldToPair.set(oldUser, { acct, user: name });

      const pk = `${acct}/${name}/${profile}`;
      if (profKeys.has(pk)) {
        fail(`duplicate profile after split: ${pk}`);
      }
      profKeys.add(pk);

      newProfs.push({
        acct,
        dl,
        profile,
        sni,
        statsOff,
        threatlogOff,
        user: name,
      });
    }

    const pairFor = (oldId: string): { acct: string; user: string } | null => {
      const hit = oldToPair.get(oldId);
      if (hit !== undefined) {
        return hit;
      }
      return splitLegacyUser(oldId, users);
    };

    const newLimbs: {
      acct: string;
      scope: LimitScope;
      user: string;
      value: string;
    }[] = [];
    const limKeys = new Set<string>();
    for (const r of lims) {
      const key = txt(r.key);
      const value = txt(r.value);
      let scope: LimitScope;
      let acct = '';
      let user = '';
      if (key === '_ip') {
        scope = 'ip';
      } else if (key.startsWith('@')) {
        acct = key.slice(1);
        if (!isValidAccountId(acct)) {
          fail(`bad account limit key: ${key}`);
        }
        scope = 'account';
      } else {
        const pair = pairFor(key);
        if (pair === null) {
          throw new NxdError(
            'failed',
            `store migration: unresolvable user limit key: ${key}`,
          );
        }
        acct = pair.acct;
        user = pair.user;
        scope = 'user';
      }
      const pk = `${scope}/${acct}/${user}`;
      if (limKeys.has(pk)) {
        fail(`duplicate limit after split: ${pk}`);
      }
      limKeys.add(pk);
      newLimbs.push({ acct, scope, user, value });
    }

    const newDbg: { acct: string; epoch: string; user: string }[] = [];
    for (const r of dbg) {
      const pair = pairFor(txt(r.user));
      if (pair === null) {
        continue; // dead debug row — dropped like the old sweep did
      }
      newDbg.push({ acct: pair.acct, epoch: txt(r.epoch), user: pair.user });
    }

    const newOwn: {
      acct: string;
      action: string;
      comment: string;
      kind: string;
      level: string;
      name: string;
      profile: string;
      user: string;
    }[] = [];
    const ownKeys = new Set<string>();
    for (const r of own) {
      const level = txt(r.level);
      const target = txt(r.target);
      const name = txt(r.name);
      const kind = txt(r.kind);
      const action = txt(r.action);
      const comment = txt(r.comment);

      let acct = '';
      let user = '';
      let profile = '';
      if (level === 'account') {
        acct = target;
      } else if (level === 'user') {
        const pair = pairFor(target);
        if (pair === null) {
          throw new NxdError(
            'failed',
            `store migration: unresolvable own-domain user target: ${target}`,
          );
        }
        acct = pair.acct;
        user = pair.user;
      } else if (level === 'profile') {
        const slash = target.lastIndexOf('/');
        const pair = slash <= 0 ? null : pairFor(target.slice(0, slash));
        if (pair === null) {
          throw new NxdError(
            'failed',
            `store migration: unresolvable own-domain profile target: ${target}`,
          );
        }
        acct = pair.acct;
        user = pair.user;
        profile = target.slice(slash + 1);
      } else {
        fail(`unknown own_domains level: ${level}`);
      }

      const pk = `${level}/${acct}/${user}/${profile}/${name}/${kind}/${action}`;
      if (ownKeys.has(pk)) {
        fail(`duplicate own_domains row after split: ${pk}`);
      }
      ownKeys.add(pk);
      newOwn.push({
        acct,
        action,
        comment,
        kind,
        level,
        name,
        profile,
        user,
      });
    }

    // All validation passed — now the destructive part, still inside
    // the transaction. profiles drops before users: node:sqlite has
    // foreign_keys on by default and the legacy profiles.user →
    // users(user) reference would fail the parent drop while child
    // rows exist.
    db.exec(
      'DROP TABLE IF EXISTS profiles; DROP TABLE IF EXISTS users; ' +
        'DROP TABLE IF EXISTS limits; DROP TABLE IF EXISTS debug_expiries; ' +
        'DROP TABLE IF EXISTS own_domains;',
    );
    db.exec(STORE_SCHEMA);

    const insUser = db.prepare('INSERT INTO users (acct, user) VALUES (?, ?)');
    for (const key of users) {
      const [acct, user] = key.split('/');
      insUser.run(acct, user);
    }

    const insProf = db.prepare(
      'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const p of newProfs) {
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
    for (const l of newLimbs) {
      insLim.run(l.scope, l.acct, l.user, l.value);
    }

    const insDbg = db.prepare(
      'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
    );
    for (const d of newDbg) {
      insDbg.run(d.acct, d.user, d.epoch);
    }

    const insOwn = db.prepare(
      'INSERT INTO own_domains (level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const o of newOwn) {
      insOwn.run(
        o.level,
        o.acct,
        o.user,
        o.profile,
        o.name,
        o.kind,
        o.action,
        o.comment,
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    if (err instanceof NxdError) {
      throw err;
    }
    throw new NxdError(
      'failed',
      `store migration failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};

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

  // A store written before the account/user split has the composite
  // shapes (users.user sole PK, profiles (user,profile) unique index,
  // limits.key, debug_expiries without acct, own_domains.target).
  // Detect on the users PK — every legacy store carries it and no new
  // store does; the limits.key check alone misses a store so old it
  // has no limits table at all. The check runs before STORE_SCHEMA:
  // the new own_domains index names columns a legacy table lacks, so
  // creating it first would fail the open.
  const userCols = db
    .prepare("SELECT name, pk FROM pragma_table_info('users')")
    .all() as { name: string; pk: number }[];
  const legacyLimits =
    db
      .prepare(
        "SELECT name FROM pragma_table_info('limits') WHERE name = 'key'",
      )
      .get() !== undefined;
  const legacy =
    legacyLimits ||
    (userCols.length > 0 &&
      userCols.some((c) => c.name === 'acct' && c.pk === 0));
  if (legacy) {
    // The migration reads the old tables, drops them, recreates the
    // schema and inserts the transformed rows — all in one transaction.
    migrateLegacyStore(db);
  } else {
    db.exec(STORE_SCHEMA);
  }

  // Drop the old profiles.ecs and profiles.path columns when they
  // exist. The drop is one-way; the data in them is dead.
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

  // Copy the rows of the old block_entries and scam_entries tables
  // into scan_entries, then drop the old table. INSERT OR IGNORE keeps
  // the scan_entries row when a row for the same host already exists.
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

  // Delete own_domains rows whose target no longer has an entity row;
  // they are dead data. The target of level 'account' is an accounts.id,
  // of level 'user' a users (acct,user) pair, of level 'profile' a
  // profiles (acct,user,profile) triple. Rows with an unknown level are
  // deleted too. The sweep is one-way and runs on every open. On a busy
  // store it is skipped: the DELETE needs the write lock, and a failed
  // open would break readStore's WAL reads — the next open retries.
  try {
    db.exec(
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
  } catch (err) {
    if (!isBusy(err)) {
      throw err;
    }
  }

  // FK enforcement stays off until every migration ran — the legacy
  // migration drops and recreates tables inside one transaction.
  db.exec('PRAGMA foreign_keys=ON');

  if (!memory) {
    // SQLite creates the db and its -wal/-shm side files with mode 0644
    // minus the umask; the store is root-only business data, so all of
    // them are tightened to 0600.
    for (const suffix of ['', '-shm', '-wal']) {
      const p = `${path}${suffix}`;
      if (existsSync(p)) {
        chmodSync(p, 0o600);
      }
    }
  }

  return db;
};

// A consistent snapshot of the store for backups:
// node:sqlite's online backup API produces a single clean file even
// while the source is WAL. A missing source is an error — the caller
// decides absent vs failed; a missing dest parent is the caller's job
// too. The snapshot holds all business data, so it is locked to mode
// 600 (backup() lands the dest at the default umask).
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

export const txt = (v: unknown): string => {
  if (typeof v !== 'string') {
    throw new NxdError('failed', 'store returned a non-text value');
  }
  return v;
};

export const num = (v: unknown): number => {
  if (typeof v !== 'number') {
    throw new NxdError('failed', 'store returned a non-number value');
  }
  return v;
};

// Read helper for the store's readers: opens the db, runs fn, closes.
// A missing file returns null so callers degrade to an empty set —
// openStore is never reached, so a read never creates the database.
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
