// Tests for core/store/db.ts — schema, WAL/permissions, the
// BEGIN IMMEDIATE transaction wrapper, and the row replace/load round
// trip. Real SQLite on temp paths; ':memory:' covers the no-files case.
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { StoreRows } from '../../../core/store/db.ts';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  closeScanEntryRow,
  countScanEntriesPastExpiry,
  insertOrUpdateScanEntryRow,
  listActiveScanEntryRows,
  listListSourceRows,
  listSafesearchRows,
  listScanEntryRows,
  markScanEntryRowsExpired,
  replaceListSourceRows,
  replaceSafesearchRows,
  syncListSourceRows,
  updateListSourceStatus,
} from '../../../core/store/catalog.ts';
import {
  openStore,
  readStore,
  runStoreTransaction,
  type ScanEntryRow,
  snapshotStore,
} from '../../../core/store/db.ts';
import {
  countOwnDomainRows,
  deleteAccountRow,
  deleteDebugRows,
  deleteOwnDomainRows,
  deleteProfilelessUserRow,
  deleteProfileRows,
  getAccountRow,
  getProfileRow,
  getUserRow,
  insertAccountRow,
  insertDebugRow,
  insertOwnDomainRow,
  insertProfileRow,
  insertUserRow,
  listAccountRows,
  listDebugRows,
  listLimitRows,
  listOwnDomainRows,
  listProfileRows,
  listUserRows,
  loadStoreRows,
  replaceStoreRows,
  setAccountQuotaRow,
  setProfileStatsOff,
  setProfileThreatlogOff,
  updateProfileCredentialField,
} from '../../../core/store/entities.ts';
import { fixtureRows } from '../../helpers.ts';

const ROWS: StoreRows = fixtureRows();

const tmpDb = (): string => {
  return join(mkdtempSync(join(tmpdir(), 'nxd-db-')), 'data.sqlite');
};

// The pre-split store shape: composite user ids, limits.key,
// own_domains.target. seedLegacy fills the five tables the migration
// rewrites plus the accounts/catalog tables it leaves alone; every
// row set defaults to empty.
interface LegacySeed {
  accounts?: {
    contact: string;
    id: string;
    maxProfiles: string;
    maxUsers: string;
  }[];
  debug?: { epoch: string; user: string }[];
  limits?: { key: string; value: string }[];
  own?: {
    action: string;
    comment: string;
    kind: string;
    level: string;
    name: string;
    target: string;
  }[];
  profiles?: {
    acct: string;
    dl: string;
    profile: string;
    sni: string;
    statsOff: number;
    threatlogOff?: number;
    user: string;
  }[];
}

const LEGACY_SCHEMA = `
CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL);
CREATE TABLE profiles (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users (user),
  profile TEXT NOT NULL,
  dl TEXT NOT NULL,
  sni TEXT NOT NULL,
  acct TEXT NOT NULL,
  stats_off INTEGER NOT NULL,
  threatlog_off INTEGER NOT NULL
);
CREATE UNIQUE INDEX profiles_user_profile ON profiles (user, profile);
CREATE TABLE limits (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE debug_expiries (
  seq INTEGER PRIMARY KEY,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
CREATE TABLE own_domains (
  level TEXT NOT NULL,
  target TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX own_domains_key ON own_domains (level, target, name, kind, action);
CREATE TABLE accounts (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  contact TEXT NOT NULL,
  max_users TEXT NOT NULL,
  max_profiles TEXT NOT NULL
);
CREATE UNIQUE INDEX accounts_id ON accounts (id);
CREATE TABLE lists (
  url TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  last_ok TEXT NOT NULL,
  name_count INTEGER NOT NULL,
  last_error TEXT NOT NULL
);
CREATE TABLE safesearch (
  target TEXT PRIMARY KEY,
  ips TEXT NOT NULL
);
CREATE TABLE scan_entries (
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

const seedLegacy = (path: string, seed: LegacySeed): void => {
  const db = new DatabaseSync(path);
  try {
    db.exec(LEGACY_SCHEMA);
    const insUser = db.prepare('INSERT INTO users (user, acct) VALUES (?, ?)');
    const seen = new Set<string>();
    for (const p of seed.profiles ?? []) {
      if (!seen.has(p.user)) {
        seen.add(p.user);
        insUser.run(p.user, p.acct);
      }
    }
    const insProf = db.prepare(
      'INSERT INTO profiles (user, profile, dl, sni, acct, stats_off, threatlog_off) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const p of seed.profiles ?? []) {
      insProf.run(
        p.user,
        p.profile,
        p.dl,
        p.sni,
        p.acct,
        p.statsOff,
        p.threatlogOff ?? 0,
      );
    }
    const insAcct = db.prepare(
      'INSERT INTO accounts (id, contact, max_users, max_profiles) VALUES (?, ?, ?, ?)',
    );
    for (const a of seed.accounts ?? []) {
      insAcct.run(a.id, a.contact, a.maxUsers, a.maxProfiles);
    }
    const insLim = db.prepare('INSERT INTO limits (key, value) VALUES (?, ?)');
    for (const l of seed.limits ?? []) {
      insLim.run(l.key, l.value);
    }
    const insDbg = db.prepare(
      'INSERT INTO debug_expiries (user, epoch) VALUES (?, ?)',
    );
    for (const d of seed.debug ?? []) {
      insDbg.run(d.user, d.epoch);
    }
    const insOwn = db.prepare(
      'INSERT INTO own_domains (level, target, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const o of seed.own ?? []) {
      insOwn.run(o.level, o.target, o.name, o.kind, o.action, o.comment);
    }
  } finally {
    db.close();
  }
};

void test('openStore creates schema, WAL and 600 files under a traverse-only dir', () => {
  const path = tmpDb();
  const db = openStore(path);
  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    assert.deepEqual(tables, [
      'accounts',
      'debug_expiries',
      'limits',
      'lists',
      'own_domains',
      'profiles',
      'safesearch',
      'scan_entries',
      'users',
    ]);
    const journal = db.prepare('PRAGMA journal_mode').get();
    assert.equal(journal?.journal_mode, 'wal');
    const fk = db.prepare('PRAGMA foreign_keys').get();
    assert.equal(fk?.foreign_keys, 1);
  } finally {
    db.close();
  }
  assert.equal(statSync(dirname(path)).mode & 0o777, 0o711);
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

void test("openStore(':memory:') touches no filesystem", () => {
  const db = openStore(':memory:');
  try {
    const loc = db.prepare('PRAGMA database_list').all() as {
      file: string;
    }[];
    assert.equal(loc[0]?.file, '');
  } finally {
    db.close();
  }
});

void test('runStoreTransaction commits on success and rolls back on throw', async () => {
  const path = tmpDb();
  const db = openStore(path);
  try {
    await runStoreTransaction(db, (d) => {
      replaceStoreRows(d, ROWS);
    });
    // visible from a second connection → really committed
    const db2 = openStore(path);
    try {
      const rows = loadStoreRows(db2);
      assert.equal(rows.profiles.length, 4);
      assert.equal(rows.accounts.length, 2);
      assert.equal(rows.limits.length, 4);
      assert.equal(rows.debug.length, 1);
    } finally {
      db2.close();
    }
    await assert.rejects(
      runStoreTransaction(db, (d) => {
        replaceStoreRows(d, {
          accounts: [],
          debug: [],
          limits: [{ acct: '', scope: 'ip', user: '', value: '1' }],
          profiles: [],
        });
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.equal(loadStoreRows(db).limits.length, 4);
  } finally {
    db.close();
  }
});

void test('runStoreTransaction maps SQLITE_BUSY to a clean NxdError', async () => {
  const path = tmpDb();
  const holder = openStore(path);
  const waiter = openStore(path, { timeout: 100 });
  try {
    holder.exec('BEGIN IMMEDIATE');
    await assert.rejects(
      runStoreTransaction(waiter, () => 'never'),
      (err: unknown) => {
        assert.ok(err instanceof NxdError);
        assert.match(err.message, /busy/);
        return true;
      },
    );
    holder.exec('ROLLBACK');
    // lock released → the same call succeeds
    assert.equal(await runStoreTransaction(waiter, () => 'ok'), 'ok');
  } finally {
    holder.close();
    waiter.close();
  }
});

void test('replaceStoreRows derives users from the profile pairs', () => {
  const db = openStore(':memory:');
  try {
    // the same bare user name under two accounts derives two pairs —
    // (acct, user) is the identity since the split
    replaceStoreRows(db, {
      accounts: [],
      debug: [],
      limits: [],
      profiles: [
        {
          acct: 'a1',
          dl: 'd',
          profile: 'p1',
          sni: 's',
          statsOff: false,
          threatlogOff: false,
          user: 'shared',
        },
        {
          acct: 'a2',
          dl: 'd',
          profile: 'p2',
          sni: 's',
          statsOff: false,
          threatlogOff: false,
          user: 'shared',
        },
      ],
    });
    assert.deepEqual(listUserRows(db), [
      { acct: 'a1', user: 'shared' },
      { acct: 'a2', user: 'shared' },
    ]);
    // consistent rows derive one users row per pair
    replaceStoreRows(db, ROWS);
    const users = db
      .prepare('SELECT acct, user FROM users ORDER BY acct, user')
      .all()
      .map((r) => ({ acct: String(r.acct), user: String(r.user) }));
    assert.deepEqual(users, [
      { acct: 'a1x', user: 'liisa' },
      { acct: 'a1x', user: 'matti' },
      { acct: 'b2y', user: 'anna' },
    ]);
    // stats_off round-trips as a boolean
    const stats = db
      .prepare('SELECT stats_off FROM profiles WHERE acct = ? AND user = ?')
      .all('a1x', 'matti')
      .map((r) => ({ stats_off: Number(r.stats_off) }));
    assert.deepEqual(stats, [{ stats_off: 1 }]);
    const threatlog = db
      .prepare('SELECT threatlog_off FROM profiles WHERE acct = ? AND user = ?')
      .all('a1x', 'matti')
      .map((r) => ({ threatlog_off: Number(r.threatlog_off) }));
    assert.deepEqual(threatlog, [{ threatlog_off: 1 }]);
    // foreign keys are enforced: a profile needs its (acct, user) pair
    assert.throws(() =>
      db
        .prepare(
          'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run('a1x', 'ghost', 'p', 'd', 's', 0, 0),
    );
  } finally {
    db.close();
  }
});

void test('snapshotStore copies a consistent readOnly-openable snapshot', async () => {
  const path = tmpDb();
  const src = openStore(path);
  try {
    replaceStoreRows(src, ROWS);
  } finally {
    src.close();
  }
  const dest = join(mkdtempSync(join(tmpdir(), 'nxd-snap-')), 'snap.sqlite');
  await snapshotStore(path, dest);
  // the snapshot holds all business data → 600 like the store itself
  assert.equal(statSync(dest).mode & 0o777, 0o600);
  const db = new DatabaseSync(dest, { readOnly: true });
  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    assert.deepEqual(tables, [
      'accounts',
      'debug_expiries',
      'limits',
      'lists',
      'own_domains',
      'profiles',
      'safesearch',
      'scan_entries',
      'users',
    ]);
    const rows = loadStoreRows(db);
    assert.equal(rows.profiles.length, 4);
    assert.equal(rows.accounts.length, 2);
    assert.equal(rows.limits.length, 4);
    assert.equal(rows.debug.length, 1);
  } finally {
    db.close();
  }
});

void test('snapshotStore rejects a missing source and a missing dest parent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-snap-'));
  const src = join(dir, 'missing.sqlite');
  await assert.rejects(snapshotStore(src, join(dir, 'snap.sqlite')), {
    kind: 'not-found',
    message: `store snapshot source missing: ${src}`,
  });
  // a real source but a dest parent that does not exist → backup() throws;
  // creating parents is the caller's job, not snapshotStore's
  const path = tmpDb();
  const db = openStore(path);
  db.close();
  await assert.rejects(
    snapshotStore(path, join(dir, 'no-such-dir', 'snap.sqlite')),
  );
});

void test('loadStoreRows preserves file order and debug duplicates', () => {
  const db = openStore(':memory:');
  try {
    replaceStoreRows(db, {
      accounts: [],
      debug: [
        { acct: 'b', epoch: '100', user: 'u_b' },
        { acct: 'a', epoch: '200', user: 'u_a' },
        { acct: 'b', epoch: '100', user: 'u_b' }, // duplicate kept
      ],
      limits: [
        { acct: 'z', scope: 'user', user: 'u', value: '1' },
        { acct: 'a', scope: 'account', user: '', value: '007' }, // leading zeros survive
        { acct: '', scope: 'ip', user: '', value: '50' },
      ],
      profiles: [
        {
          acct: 'a',
          dl: 'd2',
          profile: 'second',
          sni: 's2',
          statsOff: true,
          threatlogOff: false,
          user: 'u1',
        },
        {
          acct: 'a',
          dl: 'd1',
          profile: 'first',
          sni: 's1',
          statsOff: false,
          threatlogOff: false,
          user: 'u1',
        },
      ],
    });
    const rows = loadStoreRows(db);
    assert.deepEqual(rows.debug, [
      { acct: 'b', epoch: '100', user: 'u_b' },
      { acct: 'a', epoch: '200', user: 'u_a' },
      { acct: 'b', epoch: '100', user: 'u_b' },
    ]);
    // limits come back in scope/acct/user key order
    assert.deepEqual(rows.limits, [
      { acct: 'a', scope: 'account', user: '', value: '007' },
      { acct: '', scope: 'ip', user: '', value: '50' },
      { acct: 'z', scope: 'user', user: 'u', value: '1' },
    ]);
    assert.deepEqual(
      rows.profiles.map((p) => p.profile),
      ['second', 'first'],
    );
    assert.equal(rows.profiles[0]?.statsOff, true);
    assert.equal(rows.profiles[1]?.statsOff, false);
  } finally {
    db.close();
  }
});

void test('readStore returns null for a missing db and rows for a present one', () => {
  // tmpDb() is a path inside a fresh dir — the file is never created
  assert.equal(readStore(tmpDb(), listAccountRows), null);
  const path = tmpDb();
  const db = openStore(path);
  try {
    replaceStoreRows(db, ROWS);
  } finally {
    db.close();
  }
  assert.deepEqual(readStore(path, listAccountRows), ROWS.accounts);
});

void test('account row helpers round-trip through the accounts table', () => {
  const db = openStore(':memory:');
  try {
    assert.equal(getAccountRow(db, 'solo1'), null);
    insertAccountRow(db, {
      contact: 'solo@example.com',
      id: 'solo1',
      maxProfiles: '9',
      maxUsers: '4',
    });
    insertAccountRow(db, {
      contact: 'two@example.com',
      id: 'solo2',
      maxProfiles: '1',
      maxUsers: '1',
    });
    // seq order = insertion order, like the file order it replaces
    assert.deepEqual(
      listAccountRows(db).map((r) => r.id),
      ['solo1', 'solo2'],
    );
    assert.deepEqual(getAccountRow(db, 'solo1'), {
      contact: 'solo@example.com',
      id: 'solo1',
      maxProfiles: '9',
      maxUsers: '4',
    });
    // '08' survives verbatim like the Lua field did; the UPDATE reports
    // its row count so callers can detect a vanished account
    assert.equal(setAccountQuotaRow(db, 'solo1', '08', '30'), 1);
    assert.equal(getAccountRow(db, 'solo1')?.maxUsers, '08');
    assert.equal(setAccountQuotaRow(db, 'ghost', '1', '1'), 0);
    deleteAccountRow(db, 'solo1');
    assert.equal(getAccountRow(db, 'solo1'), null);
    // the UNIQUE index rejects a duplicate id
    assert.throws(() => {
      insertAccountRow(db, {
        contact: 'dup@example.com',
        id: 'solo2',
        maxProfiles: '1',
        maxUsers: '1',
      });
    });
  } finally {
    db.close();
  }
});

void test('user and profile row helpers round-trip and guard deletes', () => {
  const db = openStore(':memory:');
  try {
    replaceStoreRows(db, ROWS);
    // users derived by replaceStoreRows: seq order is pair order
    assert.deepEqual(listUserRows(db), [
      { acct: 'a1x', user: 'liisa' },
      { acct: 'a1x', user: 'matti' },
      { acct: 'b2y', user: 'anna' },
    ]);
    assert.deepEqual(getUserRow(db, 'b2y', 'anna'), {
      acct: 'b2y',
      user: 'anna',
    });
    // the bare name exists under a1x only — the pair lookup misses
    assert.equal(getUserRow(db, 'b2y', 'liisa'), null);
    assert.equal(getUserRow(db, 'a1x', 'ghost'), null);
    // profiles: all rows in seq order, one pair's in seq order
    assert.equal(listProfileRows(db).length, ROWS.profiles.length);
    assert.deepEqual(
      listProfileRows(db, 'a1x', 'liisa').map((p) => p.profile),
      ['default', 'kids'],
    );
    const kids = getProfileRow(db, 'a1x', 'liisa', 'kids');
    assert.ok(kids !== null);
    assert.equal(kids.statsOff, false);
    // the same bare names under another account are different rows
    assert.notEqual(getProfileRow(db, 'b2y', 'anna', 'default'), null);
    assert.equal(getProfileRow(db, 'b2y', 'liisa', 'kids'), null);
    assert.equal(getProfileRow(db, 'a1x', 'liisa', 'nope'), null);
    // insert: the FK requires the users pair first
    insertUserRow(db, { acct: 'a1x', user: 'newguy' });
    insertProfileRow(db, {
      acct: 'a1x',
      dl: 'p-new',
      profile: 'vpn',
      sni: 'new.example.com',
      statsOff: true,
      threatlogOff: true,
      user: 'newguy',
    });
    assert.equal(getProfileRow(db, 'a1x', 'newguy', 'vpn')?.statsOff, true);
    assert.equal(getProfileRow(db, 'a1x', 'newguy', 'vpn')?.threatlogOff, true);
    // the (acct, user, profile) UNIQUE index rejects a duplicate
    assert.throws(() => {
      insertProfileRow(db, {
        acct: 'a1x',
        dl: 'p-x',
        profile: 'vpn',
        sni: 'x',
        statsOff: false,
        threatlogOff: false,
        user: 'newguy',
      });
    });
    // updateProfileCredentialField lands only while the stored secret still matches —
    // only dl/sni rotate (the path column is gone since P7)
    assert.equal(
      updateProfileCredentialField(
        db,
        'a1x',
        'newguy',
        'vpn',
        'sni',
        'new.example.com',
        'rot.example.com',
      ),
      1,
    );
    assert.equal(
      getProfileRow(db, 'a1x', 'newguy', 'vpn')?.sni,
      'rot.example.com',
    );
    assert.equal(
      updateProfileCredentialField(
        db,
        'a1x',
        'newguy',
        'vpn',
        'sni',
        'new.example.com',
        'x',
      ),
      0,
    );
    assert.throws(() => {
      // @ts-expect-error — the whitelist is enforced at runtime too
      updateProfileCredentialField(db, 'a1x', 'newguy', 'vpn', 'ecs', '', 'x');
    }, /unknown profile field/);
    assert.throws(() => {
      updateProfileCredentialField(
        db,
        'a1x',
        'newguy',
        'vpn',
        // @ts-expect-error — the path column is gone since P7
        'path',
        '/dns-new',
        '/dns-rot',
      );
    }, /unknown profile field/);
    // the per-user flag writers flip every profile row of the pair
    assert.equal(setProfileStatsOff(db, 'a1x', 'liisa', true), 2);
    assert.ok(listProfileRows(db, 'a1x', 'liisa').every((p) => p.statsOff));
    assert.equal(setProfileStatsOff(db, 'a1x', 'ghost', true), 0);
    assert.equal(setProfileThreatlogOff(db, 'a1x', 'liisa', true), 2);
    assert.ok(listProfileRows(db, 'a1x', 'liisa').every((p) => p.threatlogOff));
    assert.equal(setProfileThreatlogOff(db, 'a1x', 'ghost', true), 0);
    // deleteProfileRows + deleteProfilelessUserRow: the users row goes
    // only with its last profile
    deleteProfileRows(db, 'a1x', 'newguy', 'vpn');
    assert.equal(deleteProfilelessUserRow(db, 'a1x', 'newguy'), 1);
    assert.equal(getUserRow(db, 'a1x', 'newguy'), null);
    // a1x/liisa still has 'default' → the users row survives
    deleteProfileRows(db, 'a1x', 'liisa', 'kids');
    assert.equal(deleteProfilelessUserRow(db, 'a1x', 'liisa'), 0);
    assert.notEqual(getUserRow(db, 'a1x', 'liisa'), null);
  } finally {
    db.close();
  }
});

void test('debug_expiries helpers: per-user delete, expired vs future, seq order', () => {
  const db = openStore(':memory:');
  try {
    insertDebugRow(db, 'x', 'u_b', '100');
    insertDebugRow(db, 'y', 'u_a', '200');
    insertDebugRow(db, 'x', 'u_b', '300'); // a second row for the pair — duplicates kept like the file
    insertDebugRow(db, 'x', 'u_c', '50'); // already expired at now=150
    // the setDebugMode sweep: the target pair's rows AND every expired row go
    deleteDebugRows(db, 'x', 'u_b', 150);
    assert.deepEqual(loadStoreRows(db).debug, [
      { acct: 'y', epoch: '200', user: 'u_a' },
    ]);
    // a new expiry appends in seq (file) order after the survivors
    insertDebugRow(db, 'x', 'u_b', '400');
    assert.deepEqual(loadStoreRows(db).debug, [
      { acct: 'y', epoch: '200', user: 'u_a' },
      { acct: 'x', epoch: '400', user: 'u_b' },
    ]);
    // another pair's delete keeps u_b's still-future row — and the
    // same bare name under a different account is untouched too
    insertDebugRow(db, 'z', 'u_b', '500');
    deleteDebugRows(db, 'y', 'u_a', 250);
    assert.deepEqual(loadStoreRows(db).debug, [
      { acct: 'x', epoch: '400', user: 'u_b' },
      { acct: 'z', epoch: '500', user: 'u_b' },
    ]);
  } finally {
    db.close();
  }
});

void test('own_domains helpers: dedup, allow+deny pair, scoped deletes', () => {
  const db = openStore(':memory:');
  try {
    const key = {
      acct: 'a1x',
      level: 'profile' as const,
      profile: 'kids',
      user: 'liisa',
    };
    const row = {
      acct: 'a1x',
      action: 'allow' as const,
      comment: 'own',
      kind: 'exact' as const,
      level: 'profile' as const,
      name: 'example.com',
      profile: 'kids',
      user: 'liisa',
    };
    insertOwnDomainRow(db, row);
    // the UNIQUE (level,acct,user,profile,name,kind,action) index
    // collapses an exact duplicate — INSERT OR IGNORE, like a re-added rule
    insertOwnDomainRow(db, row);
    assert.equal(listOwnDomainRows(db).length, 1);
    // allow and deny coexist on the same name+kind
    insertOwnDomainRow(db, { ...row, action: 'deny' });
    assert.equal(listOwnDomainRows(db).length, 2);
    // a different kind is a different row
    insertOwnDomainRow(db, { ...row, kind: 'regex' });
    assert.equal(listOwnDomainRows(db).length, 3);
    // count/delete by the key tuple, narrowed by name+kind
    assert.equal(countOwnDomainRows(db, key), 3);
    assert.equal(countOwnDomainRows(db, key, 'example.com', 'exact'), 2);
    assert.equal(deleteOwnDomainRows(db, key, 'example.com', 'exact'), 2);
    assert.deepEqual(
      listOwnDomainRows(db).map((r) => `${r.action}/${r.kind}`),
      ['allow/regex'],
    );
    assert.equal(deleteOwnDomainRows(db, key), 1);
    assert.equal(listOwnDomainRows(db).length, 0);
    // a lone name or kind half is a caller bug
    assert.throws(() => {
      deleteOwnDomainRows(db, key, 'example.com');
    }, /name and kind/);
    // the optional action filter narrows the count to one action —
    // the own-domain cap's per-action semantics (ua_/ud_, aa_/ad_)
    insertOwnDomainRow(db, row);
    insertOwnDomainRow(db, { ...row, action: 'deny' });
    assert.equal(countOwnDomainRows(db, key, undefined, undefined, 'allow'), 1);
    assert.equal(countOwnDomainRows(db, key, undefined, undefined, 'deny'), 1);
    // and it composes with name+kind for the del-domain count
    assert.equal(
      countOwnDomainRows(db, key, 'example.com', 'exact', 'deny'),
      1,
    );
    // the same names under another account are different rows
    insertOwnDomainRow(db, {
      ...row,
      acct: 'b2y',
      user: 'anna',
    });
    assert.equal(countOwnDomainRows(db, key), 2);
  } finally {
    db.close();
  }
});

void test('lists helpers: replace swaps all, updateListSourceStatus updates one', () => {
  const db = openStore(':memory:');
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'threat', url: 'https://b.example/y' },
    ]);
    // fresh rows carry the empty status ('0', 0, '')
    assert.deepEqual(listListSourceRows(db), [
      {
        category: 'ads',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: 'https://a.example/x',
      },
      {
        category: 'threat',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: 'https://b.example/y',
      },
    ]);
    updateListSourceStatus(db, 'https://a.example/x', {
      lastError: '',
      lastOk: '123456',
      nameCount: 42,
    });
    updateListSourceStatus(db, 'https://b.example/y', {
      lastError: 'http 503',
      lastOk: '100',
      nameCount: 10,
    });
    const rows = listListSourceRows(db);
    assert.equal(rows[0]?.lastOk, '123456');
    assert.equal(rows[0]?.nameCount, 42);
    assert.equal(rows[1]?.lastError, 'http 503');
    // a full replace resets the status columns
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://c.example/z' },
    ]);
    assert.deepEqual(listListSourceRows(db), [
      {
        category: 'ads',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: 'https://c.example/z',
      },
    ]);
  } finally {
    db.close();
  }
});

void test('syncListSourceRows mirrors the catalog and keeps row status', () => {
  const db = openStore(':memory:');
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'ads', url: 'https://gone.example/z' },
    ]);
    updateListSourceStatus(db, 'https://a.example/x', {
      lastError: 'http 503',
      lastOk: '100',
      nameCount: 42,
    });
    syncListSourceRows(
      db,
      new Map([
        ['https://a.example/x', 'threat' as const], // category change
        ['https://b.example/y', 'ads' as const], // missing → insert
      ]),
    );
    // the kept row's category updated; its status fields untouched —
    // the removed url is gone entirely
    assert.deepEqual(listListSourceRows(db), [
      {
        category: 'threat',
        lastError: 'http 503',
        lastOk: '100',
        nameCount: 42,
        url: 'https://a.example/x',
      },
      {
        category: 'ads',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: 'https://b.example/y',
      },
    ]);
  } finally {
    db.close();
  }
});

// The canonical legacy fixture: two accounts, two users under a1x and
// one under b2y, every limits scope, a debug row and one own_domains
// row per level.
const LEGACY_OK: LegacySeed = {
  accounts: [
    {
      contact: 'a1x@example.com',
      id: 'a1x',
      maxProfiles: '20',
      maxUsers: '5',
    },
    {
      contact: 'b2y@example.com',
      id: 'b2y',
      maxProfiles: '10',
      maxUsers: '3',
    },
  ],
  debug: [
    { epoch: '1893456000', user: 'a1x_liisa' },
    { epoch: '100', user: 'ghost_user' }, // unresolvable → dropped
  ],
  limits: [
    { key: 'a1x_liisa', value: '100' },
    { key: 'b2y_anna', value: '0' },
    { key: '@a1x', value: '500' },
    { key: '_ip', value: '50' },
  ],
  own: [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'example.com',
      target: 'a1x',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'ad.example.com',
      target: 'a1x_liisa',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'regex',
      level: 'profile',
      name: 'track.example.com',
      target: 'a1x_liisa/kids',
    },
  ],
  profiles: [
    {
      acct: 'a1x',
      dl: 'p-aaaaaaaaaaaaaaaa',
      profile: 'default',
      sni: 'aaaaaaaaaaaaaaaa.example.com',
      statsOff: 0,
      user: 'a1x_liisa',
    },
    {
      acct: 'a1x',
      dl: 'p-bbbbbbbbbbbbbbbb',
      profile: 'kids',
      sni: 'bbbbbbbbbbbbbbbb.example.com',
      statsOff: 0,
      user: 'a1x_liisa',
    },
    {
      acct: 'a1x',
      dl: 'p-cccccccccccccccc',
      profile: 'default',
      sni: 'cccccccccccccccc.example.com',
      statsOff: 1,
      threatlogOff: 1,
      user: 'a1x_matti',
    },
    {
      acct: 'b2y',
      dl: 'p-dddddddddddddddd',
      profile: 'default',
      sni: 'dddddddddddddddd.example.com',
      statsOff: 0,
      user: 'b2y_anna',
    },
  ],
};

void test('openStore migrates a legacy store into (acct, user) pairs', () => {
  const path = tmpDb();
  seedLegacy(path, LEGACY_OK);
  const db = openStore(path);
  try {
    // users are the bare names under their account
    assert.deepEqual(listUserRows(db), [
      { acct: 'a1x', user: 'liisa' },
      { acct: 'a1x', user: 'matti' },
      { acct: 'b2y', user: 'anna' },
    ]);
    // profiles keep seq order with the split names
    assert.deepEqual(
      listProfileRows(db).map((p) => `${p.acct}/${p.user}/${p.profile}`),
      [
        'a1x/liisa/default',
        'a1x/liisa/kids',
        'a1x/matti/default',
        'b2y/anna/default',
      ],
    );
    // limits land in the scope columns; the flat keys read back the same
    assert.deepEqual(
      listLimitRows(db).map((r) => ({
        acct: r.acct,
        scope: r.scope,
        user: r.user,
        value: r.value,
      })),
      [
        { acct: 'a1x', scope: 'account', user: '', value: '500' },
        { acct: '', scope: 'ip', user: '', value: '50' },
        { acct: 'a1x', scope: 'user', user: 'liisa', value: '100' },
        { acct: 'b2y', scope: 'user', user: 'anna', value: '0' },
      ],
    );
    // the unresolvable debug row dropped; the live one kept its pair
    assert.deepEqual(listDebugRows(db), [
      { acct: 'a1x', epoch: '1893456000', user: 'liisa' },
    ]);
    // own_domains targets resolved to the pair columns
    assert.deepEqual(
      listOwnDomainRows(db).map(
        (r) => `${r.level}:${r.acct}/${r.user}/${r.profile}:${r.name}`,
      ),
      [
        'account:a1x//:example.com',
        'profile:a1x/liisa/kids:track.example.com',
        'user:a1x/liisa/:ad.example.com',
      ],
    );
    // the rest of the schema applied around the recreated tables
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => String(r.name));
    assert.deepEqual(tables, [
      'accounts',
      'debug_expiries',
      'limits',
      'lists',
      'own_domains',
      'profiles',
      'safesearch',
      'scan_entries',
      'users',
    ]);
  } finally {
    db.close();
  }
  // a second open is a no-op — the store is already in the new shape
  const again = openStore(path);
  try {
    assert.equal(listProfileRows(again).length, 4);
  } finally {
    again.close();
  }
});

void test('openStore migrates a profiles table missing threatlog_off', () => {
  const path = tmpDb();
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL);
      CREATE TABLE profiles (
        seq INTEGER PRIMARY KEY,
        user TEXT NOT NULL REFERENCES users (user),
        profile TEXT NOT NULL,
        dl TEXT NOT NULL,
        sni TEXT NOT NULL,
        acct TEXT NOT NULL,
        stats_off INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX profiles_user_profile ON profiles (user, profile);
      CREATE TABLE limits (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE debug_expiries (seq INTEGER PRIMARY KEY, user TEXT NOT NULL, epoch TEXT NOT NULL);
      CREATE TABLE own_domains (level TEXT NOT NULL, target TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, action TEXT NOT NULL, comment TEXT NOT NULL);
      INSERT INTO users (user, acct) VALUES ('a1x_liisa', 'a1x');
      INSERT INTO profiles (user, profile, dl, sni, acct, stats_off)
        VALUES ('a1x_liisa', 'default', 'd1', 's1', 'a1x', 0);
    `);
  } finally {
    db.close();
  }
  const migrated = openStore(path);
  try {
    const rows = listProfileRows(migrated);
    assert.deepEqual(rows, [
      {
        acct: 'a1x',
        dl: 'd1',
        profile: 'default',
        sni: 's1',
        statsOff: false,
        threatlogOff: false,
        user: 'liisa',
      },
    ]);
  } finally {
    migrated.close();
  }
});

void test('openStore migration fails on a non-canonical user id and keeps the old schema', () => {
  const path = tmpDb();
  seedLegacy(path, {
    profiles: [
      {
        acct: 'a1x',
        dl: 'd1',
        profile: 'default',
        sni: 's1',
        statsOff: 0,
        user: 'liisa', // no '<acct>_' prefix — not canonical
      },
    ],
  });
  assert.throws(() => openStore(path), /non-canonical user id/);
  // the rollback left the legacy tables in place
  const raw = new DatabaseSync(path);
  try {
    const cols = raw
      .prepare("SELECT name FROM pragma_table_info('limits')")
      .all()
      .map((r) => String(r.name));
    assert.deepEqual(cols, ['key', 'value']);
  } finally {
    raw.close();
  }
});

void test('openStore migration fails when the id prefix is not the row acct', () => {
  const path = tmpDb();
  seedLegacy(path, {
    profiles: [
      {
        acct: 'b2y',
        dl: 'd1',
        profile: 'default',
        sni: 's1',
        statsOff: 0,
        user: 'a1x_liisa', // canonical shape but for another account
      },
    ],
  });
  assert.throws(() => openStore(path), /non-canonical user id/);
});

void test('openStore migration fails on an unresolvable limit key', () => {
  const path = tmpDb();
  seedLegacy(path, {
    ...LEGACY_OK,
    limits: [{ key: 'a1x_ghost', value: '5' }],
  });
  assert.throws(() => openStore(path), /unresolvable user limit key/);
});

void test('openStore migration fails on an unresolvable own-domain target', () => {
  const path = tmpDb();
  seedLegacy(path, {
    ...LEGACY_OK,
    own: [
      {
        action: 'deny',
        comment: 'own',
        kind: 'exact',
        level: 'user',
        name: 'x.example.com',
        target: 'a1x_ghost',
      },
    ],
  });
  assert.throws(() => openStore(path), /unresolvable own-domain user target/);
});

void test('openStore migration fails when two rows collapse to one pair', () => {
  const path = tmpDb();
  const db = new DatabaseSync(path);
  try {
    // a hand-made legacy store without the (user, profile) unique
    // index — two rows that would collapse to the same new key
    db.exec(`
      CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL);
      CREATE TABLE profiles (
        seq INTEGER PRIMARY KEY,
        user TEXT NOT NULL,
        profile TEXT NOT NULL,
        dl TEXT NOT NULL,
        sni TEXT NOT NULL,
        acct TEXT NOT NULL,
        stats_off INTEGER NOT NULL,
        threatlog_off INTEGER NOT NULL
      );
      CREATE TABLE limits (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE debug_expiries (seq INTEGER PRIMARY KEY, user TEXT NOT NULL, epoch TEXT NOT NULL);
      CREATE TABLE own_domains (level TEXT NOT NULL, target TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, action TEXT NOT NULL, comment TEXT NOT NULL);
      INSERT INTO users (user, acct) VALUES ('a1x_liisa', 'a1x');
      INSERT INTO profiles (user, profile, dl, sni, acct, stats_off, threatlog_off) VALUES
        ('a1x_liisa', 'default', 'd1', 's1', 'a1x', 0, 0),
        ('a1x_liisa', 'default', 'd2', 's2', 'a1x', 0, 0);
    `);
  } finally {
    db.close();
  }
  assert.throws(() => openStore(path), /duplicate profile after split/);
});

void test('openStore sweeps orphaned own_domains rows, keeps live targets', () => {
  const path = tmpDb();
  const db = openStore(path);
  try {
    replaceStoreRows(db, ROWS);
    // leftovers of deleted targets (drops before they rode the entity
    // transaction, or hand SQL) and a row of an unknown level
    const row = {
      acct: 'a1x',
      action: 'deny' as const,
      comment: 'own',
      kind: 'exact' as const,
      name: 'stale.example.com',
      profile: '',
      user: '',
    };
    insertOwnDomainRow(db, { ...row, level: 'user', user: 'ghost' });
    insertOwnDomainRow(db, {
      ...row,
      level: 'profile',
      profile: 'gone',
      user: 'liisa',
    });
    insertOwnDomainRow(db, { ...row, acct: 'z9z', level: 'account' });
    // 'service' is outside OwnDomainLevel — raw insert like a leftover
    // from before the level was removed
    db.prepare(
      'INSERT INTO own_domains (level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('service', '', '', '', 'old.example.com', 'exact', 'deny', '');
    // live targets survive: the level's mapped entity row exists
    insertOwnDomainRow(db, { ...row, level: 'user', user: 'liisa' });
    insertOwnDomainRow(db, {
      ...row,
      level: 'profile',
      profile: 'kids',
      user: 'liisa',
    });
    insertOwnDomainRow(db, { ...row, level: 'account' });
    assert.equal(listOwnDomainRows(db).length, 7);
  } finally {
    db.close();
  }
  // the sweep runs on open — a second connection sees the result
  const db2 = openStore(path);
  try {
    assert.deepEqual(
      listOwnDomainRows(db2).map(
        (r) => `${r.level}:${r.acct}/${r.user}/${r.profile}`,
      ),
      ['account:a1x//', 'profile:a1x/liisa/kids', 'user:a1x/liisa/'],
    );
  } finally {
    db2.close();
  }
});

void test('safesearch helpers: whole-table swap, ORDER BY target', () => {
  const db = openStore(':memory:');
  try {
    // an empty table lists as []
    assert.deepEqual(listSafesearchRows(db), []);
    replaceSafesearchRows(db, [
      { ips: '192.0.2.2', target: 'strict.bing.com' },
      {
        ips: '192.0.2.9,2001:db8::1,2001:db8::9',
        target: 'forcesafesearch.google.com',
      },
    ]);
    // SELECT … ORDER BY target — not insertion order
    assert.deepEqual(listSafesearchRows(db), [
      {
        ips: '192.0.2.9,2001:db8::1,2001:db8::9',
        target: 'forcesafesearch.google.com',
      },
      { ips: '192.0.2.2', target: 'strict.bing.com' },
    ]);
    // a second replace swaps the whole table (the replaceListSourceRows shape)
    replaceSafesearchRows(db, [
      { ips: '192.0.2.20,2001:db8::20', target: 'restrict.youtube.com' },
    ]);
    assert.deepEqual(listSafesearchRows(db), [
      { ips: '192.0.2.20,2001:db8::20', target: 'restrict.youtube.com' },
    ]);
    // replace with [] clears the table
    replaceSafesearchRows(db, []);
    assert.deepEqual(listSafesearchRows(db), []);
  } finally {
    db.close();
  }
});

void test('scan_entries helpers: upsert re-arms, close and expire flip state', () => {
  const db = openStore(':memory:');
  try {
    const row: ScanEntryRow = {
      brandKey: 'nordea',
      expiresMs: 2000,
      firstSeenMs: 1000,
      host: 'scam.example.com',
      sessionId: 'sess1',
      source: 'scan',
      state: 'active',
      validatedMs: 1500,
    };
    insertOrUpdateScanEntryRow(db, row);
    assert.deepEqual(listScanEntryRows(db), [row]);
    // active + unexpired at now=1500, expired at now=2000 (expires_ms <= now)
    assert.deepEqual(
      listActiveScanEntryRows(db, 1500).map((r) => r.host),
      ['scam.example.com'],
    );
    assert.equal(listActiveScanEntryRows(db, 2000).length, 0);
    // a re-add keeps the original first_seen_ms but resets state,
    // validated/expires and the other mutable fields
    insertOrUpdateScanEntryRow(db, {
      ...row,
      expiresMs: 9000,
      firstSeenMs: 8000, // ignored on conflict
      sessionId: 'sess2',
      source: 'manual',
      state: 'active',
      validatedMs: 7000,
    });
    assert.deepEqual(listScanEntryRows(db), [
      {
        ...row,
        expiresMs: 9000,
        sessionId: 'sess2',
        source: 'manual',
        validatedMs: 7000,
      },
    ]);
    // close returns the affected count; a second close or a ghost is 0
    assert.equal(closeScanEntryRow(db, 'scam.example.com'), 1);
    assert.equal(listScanEntryRows(db)[0]?.state, 'closed');
    assert.equal(closeScanEntryRow(db, 'scam.example.com'), 0);
    assert.equal(closeScanEntryRow(db, 'ghost.example.com'), 0);
    // a closed row is never active and never expires
    assert.equal(listActiveScanEntryRows(db, 100).length, 0);
    assert.equal(countScanEntriesPastExpiry(db, 99999), 0);
    assert.equal(markScanEntryRowsExpired(db, 99999), 0);
    // a re-add re-arms a closed row to active
    insertOrUpdateScanEntryRow(db, { ...row, expiresMs: 3000 });
    assert.equal(listScanEntryRows(db)[0]?.state, 'active');
  } finally {
    db.close();
  }
});

void test('markScanEntryRowsExpired flips only active rows past expiry', () => {
  const db = openStore(':memory:');
  try {
    const base: ScanEntryRow = {
      brandKey: '',
      expiresMs: 1000,
      firstSeenMs: 100,
      host: 'x',
      sessionId: '',
      source: 'manual',
      state: 'active',
      validatedMs: 100,
    };
    insertOrUpdateScanEntryRow(db, {
      ...base,
      expiresMs: 500,
      host: 'old.example.com',
    });
    insertOrUpdateScanEntryRow(db, {
      ...base,
      expiresMs: 1000,
      host: 'edge.example.com',
    });
    insertOrUpdateScanEntryRow(db, {
      ...base,
      expiresMs: 5000,
      host: 'live.example.com',
    });
    closeScanEntryRow(db, 'edge.example.com');
    assert.equal(countScanEntriesPastExpiry(db, 1000), 1); // only old
    assert.equal(markScanEntryRowsExpired(db, 1000), 1);
    assert.deepEqual(
      listScanEntryRows(db).map((r) => `${r.host}:${r.state}`),
      [
        'edge.example.com:closed',
        'live.example.com:active',
        'old.example.com:expired',
      ],
    );
    // the edge row at exactly now is expired too once active
    insertOrUpdateScanEntryRow(db, {
      ...base,
      expiresMs: 1000,
      host: 'exact.example.com',
    });
    assert.equal(countScanEntriesPastExpiry(db, 1000), 1);
    assert.equal(markScanEntryRowsExpired(db, 1000), 1);
    assert.equal(
      listScanEntryRows(db).find((r) => r.host === 'exact.example.com')?.state,
      'expired',
    );
    // nothing left to flip
    assert.equal(countScanEntriesPastExpiry(db, 1000), 0);
    assert.equal(markScanEntryRowsExpired(db, 1000), 0);
    // listScanEntryRows returns host order
    assert.deepEqual(
      listScanEntryRows(db).map((r) => r.host),
      [
        'edge.example.com',
        'exact.example.com',
        'live.example.com',
        'old.example.com',
      ],
    );
  } finally {
    db.close();
  }
});

void test('openStore migrates legacy entries tables into scan_entries', () => {
  // stores from before the 2026-11-28 renames: scam_entries (first
  // ship) and block_entries (the intermediate name on mini)
  for (const old of ['block_entries', 'scam_entries']) {
    const path = tmpDb();
    const raw = new DatabaseSync(path);
    raw.exec(`CREATE TABLE ${old} (
      host TEXT PRIMARY KEY,
      brand_key TEXT NOT NULL,
      state TEXT NOT NULL,
      source TEXT NOT NULL,
      first_seen_ms INTEGER NOT NULL,
      validated_ms INTEGER NOT NULL,
      expires_ms INTEGER NOT NULL,
      session_id TEXT NOT NULL
    );`);
    raw
      .prepare(
        `INSERT INTO ${old} (host, brand_key, state, source, ` +
          'first_seen_ms, validated_ms, expires_ms, session_id) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('kept.example.com', '', 'active', 'manual', 1000, 1000, 9000, '');
    raw.close();
    const db = openStore(path);
    try {
      const names = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%entries'",
        )
        .all()
        .map((r) => r.name);
      assert.deepEqual(names, ['scan_entries']);
      assert.deepEqual(listScanEntryRows(db), [
        {
          brandKey: '',
          expiresMs: 9000,
          firstSeenMs: 1000,
          host: 'kept.example.com',
          sessionId: '',
          source: 'manual',
          state: 'active',
          validatedMs: 1000,
        },
      ]);
    } finally {
      db.close();
    }
    // a second open is a no-op — the migration already ran
    const again = openStore(path);
    try {
      assert.equal(listScanEntryRows(again).length, 1);
    } finally {
      again.close();
    }
  }
});
