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
  countExpiredScanEntries,
  expireScanEntryRows,
  listActiveScanEntryRows,
  listListRows,
  listSafesearchRows,
  listScanEntryRows,
  replaceListRows,
  replaceSafesearchRows,
  setListStatus,
  syncListRows,
  upsertScanEntryRow,
} from '../../../core/store/catalog.ts';
import {
  openStore,
  readStore,
  type ScanEntryRow,
  snapshotStore,
  withStore,
} from '../../../core/store/db.ts';
import {
  countOwnDomainRows,
  deleteAccountRow,
  deleteDebugRows,
  deleteOwnDomainRows,
  deleteProfileRows,
  deleteUserRowIfProfileless,
  getAccountRow,
  getProfileRow,
  getUserRow,
  insertAccountRow,
  insertDebugRow,
  insertOwnDomainRow,
  insertProfileRow,
  insertUserRow,
  listAccountRows,
  listOwnDomainRows,
  listProfileRows,
  listUserRows,
  loadStoreRows,
  replaceStoreRows,
  setAccountQuotaRow,
  setProfileField,
  setProfileStats,
  setProfileThreatlog,
} from '../../../core/store/entities.ts';
import { fixtureRows } from '../../helpers.ts';

const ROWS: StoreRows = fixtureRows();

const tmpDb = (): string => {
  return join(mkdtempSync(join(tmpdir(), 'nxd-db-')), 'data.sqlite');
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

void test('withStore commits on success and rolls back on throw', async () => {
  const path = tmpDb();
  const db = openStore(path);
  try {
    await withStore(db, (d) => {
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
      withStore(db, (d) => {
        replaceStoreRows(d, {
          accounts: [],
          debug: [],
          limits: [{ key: 'x', value: '1' }],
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

void test('withStore maps SQLITE_BUSY to a clean NxdError', async () => {
  const path = tmpDb();
  const holder = openStore(path);
  const waiter = openStore(path, { timeout: 100 });
  try {
    holder.exec('BEGIN IMMEDIATE');
    await assert.rejects(
      withStore(waiter, () => 'never'),
      (err: unknown) => {
        assert.ok(err instanceof NxdError);
        assert.match(err.message, /busy/);
        return true;
      },
    );
    holder.exec('ROLLBACK');
    // lock released → the same call succeeds
    assert.equal(await withStore(waiter, () => 'ok'), 'ok');
  } finally {
    holder.close();
    waiter.close();
  }
});

void test('replaceStoreRows derives users and rejects inconsistent acct', () => {
  const db = openStore(':memory:');
  try {
    assert.throws(() => {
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
            user: 'u1',
          },
          {
            acct: 'a2',
            dl: 'd',
            profile: 'p2',
            sni: 's',
            statsOff: false,
            threatlogOff: false,
            user: 'u1',
          },
        ],
      });
    }, /inconsistent acct/);
    // consistent rows derive one users row per user
    replaceStoreRows(db, ROWS);
    const users = db
      .prepare('SELECT user, acct FROM users ORDER BY user')
      .all()
      .map((r) => ({ acct: String(r.acct), user: String(r.user) }));
    assert.deepEqual(users, [
      { acct: 'a1x', user: 'a1x_liisa' },
      { acct: 'a1x', user: 'a1x_matti' },
      { acct: 'b2y', user: 'b2y_anna' },
    ]);
    // stats_off round-trips as a boolean
    const stats = db
      .prepare('SELECT stats_off FROM profiles WHERE user = ?')
      .all('a1x_matti')
      .map((r) => ({ stats_off: Number(r.stats_off) }));
    assert.deepEqual(stats, [{ stats_off: 1 }]);
    const threatlog = db
      .prepare('SELECT threatlog_off FROM profiles WHERE user = ?')
      .all('a1x_matti')
      .map((r) => ({ threatlog_off: Number(r.threatlog_off) }));
    assert.deepEqual(threatlog, [{ threatlog_off: 1 }]);
    // foreign keys are enforced
    assert.throws(() =>
      db
        .prepare(
          'INSERT INTO profiles (user, profile, dl, sni, acct, stats_off, threatlog_off) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run('ghost', 'p', 'd', 's', 'a', 0, 0),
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
        { epoch: '100', user: 'u_b' },
        { epoch: '200', user: 'u_a' },
        { epoch: '100', user: 'u_b' }, // duplicate kept
      ],
      limits: [
        { key: 'z_user', value: '1' },
        { key: '@acct', value: '007' }, // leading zeros survive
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
      { epoch: '100', user: 'u_b' },
      { epoch: '200', user: 'u_a' },
      { epoch: '100', user: 'u_b' },
    ]);
    assert.deepEqual(rows.limits, [
      { key: '@acct', value: '007' },
      { key: 'z_user', value: '1' },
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
    // users derived by replaceStoreRows: seq order is user order
    assert.deepEqual(listUserRows(db), [
      { acct: 'a1x', user: 'a1x_liisa' },
      { acct: 'a1x', user: 'a1x_matti' },
      { acct: 'b2y', user: 'b2y_anna' },
    ]);
    assert.deepEqual(getUserRow(db, 'b2y_anna'), {
      acct: 'b2y',
      user: 'b2y_anna',
    });
    assert.equal(getUserRow(db, 'ghost'), null);
    // profiles: all rows in seq order, one user's in seq order
    assert.equal(listProfileRows(db).length, ROWS.profiles.length);
    assert.deepEqual(
      listProfileRows(db, 'a1x_liisa').map((p) => p.profile),
      ['default', 'kids'],
    );
    const kids = getProfileRow(db, 'a1x_liisa', 'kids');
    assert.ok(kids !== null);
    assert.equal(kids.statsOff, false);
    assert.equal(getProfileRow(db, 'a1x_liisa', 'nope'), null);
    // insert: the FK requires the users row first
    insertUserRow(db, { acct: 'a1x', user: 'a1x_new' });
    insertProfileRow(db, {
      acct: 'a1x',
      dl: 'p-new',
      profile: 'vpn',
      sni: 'new.example.com',
      statsOff: true,
      threatlogOff: true,
      user: 'a1x_new',
    });
    assert.equal(getProfileRow(db, 'a1x_new', 'vpn')?.statsOff, true);
    assert.equal(getProfileRow(db, 'a1x_new', 'vpn')?.threatlogOff, true);
    // the (user, profile) UNIQUE index rejects a duplicate
    assert.throws(() => {
      insertProfileRow(db, {
        acct: 'a1x',
        dl: 'p-x',
        profile: 'vpn',
        sni: 'x',
        statsOff: false,
        threatlogOff: false,
        user: 'a1x_new',
      });
    });
    // setProfileField lands only while the stored secret still matches —
    // only dl/sni rotate (the path column is gone since P7)
    assert.equal(
      setProfileField(
        db,
        'a1x_new',
        'vpn',
        'sni',
        'new.example.com',
        'rot.example.com',
      ),
      1,
    );
    assert.equal(getProfileRow(db, 'a1x_new', 'vpn')?.sni, 'rot.example.com');
    assert.equal(
      setProfileField(db, 'a1x_new', 'vpn', 'sni', 'new.example.com', 'x'),
      0,
    );
    assert.throws(() => {
      // @ts-expect-error — the whitelist is enforced at runtime too
      setProfileField(db, 'a1x_new', 'vpn', 'ecs', '', 'x');
    }, /unknown profile field/);
    assert.throws(() => {
      // @ts-expect-error — the path column is gone since P7
      setProfileField(db, 'a1x_new', 'vpn', 'path', '/dns-new', '/dns-rot');
    }, /unknown profile field/);
    // the per-user flag writers flip every profile row of the user
    assert.equal(setProfileStats(db, 'a1x_liisa', true), 2);
    assert.ok(listProfileRows(db, 'a1x_liisa').every((p) => p.statsOff));
    assert.equal(setProfileStats(db, 'ghost', true), 0);
    assert.equal(setProfileThreatlog(db, 'a1x_liisa', true), 2);
    assert.ok(listProfileRows(db, 'a1x_liisa').every((p) => p.threatlogOff));
    assert.equal(setProfileThreatlog(db, 'ghost', true), 0);
    // deleteProfileRows + deleteUserRowIfProfileless: the users row goes
    // only with its last profile
    deleteProfileRows(db, 'a1x_new', 'vpn');
    assert.equal(deleteUserRowIfProfileless(db, 'a1x_new'), 1);
    assert.equal(getUserRow(db, 'a1x_new'), null);
    // a1x_liisa still has 'default' → the users row survives
    deleteProfileRows(db, 'a1x_liisa', 'kids');
    assert.equal(deleteUserRowIfProfileless(db, 'a1x_liisa'), 0);
    assert.notEqual(getUserRow(db, 'a1x_liisa'), null);
  } finally {
    db.close();
  }
});

void test('debug_expiries helpers: per-user delete, expired vs future, seq order', () => {
  const db = openStore(':memory:');
  try {
    insertDebugRow(db, 'u_b', '100');
    insertDebugRow(db, 'u_a', '200');
    insertDebugRow(db, 'u_b', '300'); // a second row for u_b — duplicates kept like the file
    insertDebugRow(db, 'u_c', '50'); // already expired at now=150
    // the setDebug sweep: the target user's rows AND every expired row go
    deleteDebugRows(db, 'u_b', 150);
    assert.deepEqual(loadStoreRows(db).debug, [{ epoch: '200', user: 'u_a' }]);
    // a new expiry appends in seq (file) order after the survivors
    insertDebugRow(db, 'u_b', '400');
    assert.deepEqual(loadStoreRows(db).debug, [
      { epoch: '200', user: 'u_a' },
      { epoch: '400', user: 'u_b' },
    ]);
    // another user's delete keeps u_b's still-future row
    deleteDebugRows(db, 'u_a', 250);
    assert.deepEqual(loadStoreRows(db).debug, [{ epoch: '400', user: 'u_b' }]);
  } finally {
    db.close();
  }
});

void test('own_domains helpers: dedup, allow+deny pair, scoped deletes', () => {
  const db = openStore(':memory:');
  try {
    const row = {
      action: 'allow' as const,
      comment: 'own',
      kind: 'exact' as const,
      level: 'profile' as const,
      name: 'example.com',
      target: 'a1x_liisa/kids',
    };
    insertOwnDomainRow(db, row);
    // the UNIQUE (level,target,name,kind,action) index collapses an
    // exact duplicate — INSERT OR IGNORE, like a re-added rule
    insertOwnDomainRow(db, row);
    assert.equal(listOwnDomainRows(db).length, 1);
    // allow and deny coexist on the same name+kind
    insertOwnDomainRow(db, { ...row, action: 'deny' });
    assert.equal(listOwnDomainRows(db).length, 2);
    // a different kind is a different row
    insertOwnDomainRow(db, { ...row, kind: 'regex' });
    assert.equal(listOwnDomainRows(db).length, 3);
    // count/delete by level+target, narrowed by name+kind
    assert.equal(countOwnDomainRows(db, 'profile', 'a1x_liisa/kids'), 3);
    assert.equal(
      countOwnDomainRows(
        db,
        'profile',
        'a1x_liisa/kids',
        'example.com',
        'exact',
      ),
      2,
    );
    assert.equal(
      deleteOwnDomainRows(
        db,
        'profile',
        'a1x_liisa/kids',
        'example.com',
        'exact',
      ),
      2,
    );
    assert.deepEqual(
      listOwnDomainRows(db).map((r) => `${r.action}/${r.kind}`),
      ['allow/regex'],
    );
    assert.equal(deleteOwnDomainRows(db, 'profile', 'a1x_liisa/kids'), 1);
    assert.equal(listOwnDomainRows(db).length, 0);
    // a lone name or kind half is a caller bug
    assert.throws(() => {
      deleteOwnDomainRows(db, 'profile', 'x', 'example.com');
    }, /name and kind/);
    // the optional action filter narrows the count to one action —
    // the own-domain cap's per-action semantics (ua_/ud_, aa_/ad_)
    insertOwnDomainRow(db, row);
    insertOwnDomainRow(db, { ...row, action: 'deny' });
    assert.equal(
      countOwnDomainRows(
        db,
        'profile',
        'a1x_liisa/kids',
        undefined,
        undefined,
        'allow',
      ),
      1,
    );
    assert.equal(
      countOwnDomainRows(
        db,
        'profile',
        'a1x_liisa/kids',
        undefined,
        undefined,
        'deny',
      ),
      1,
    );
    // and it composes with name+kind for the del-domain count
    assert.equal(
      countOwnDomainRows(
        db,
        'profile',
        'a1x_liisa/kids',
        'example.com',
        'exact',
        'deny',
      ),
      1,
    );
  } finally {
    db.close();
  }
});

void test('lists helpers: replace swaps all, setListStatus updates one', () => {
  const db = openStore(':memory:');
  try {
    replaceListRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'threat', url: 'https://b.example/y' },
    ]);
    // fresh rows carry the empty status ('0', 0, '')
    assert.deepEqual(listListRows(db), [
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
    setListStatus(db, 'https://a.example/x', {
      lastError: '',
      lastOk: '123456',
      nameCount: 42,
    });
    setListStatus(db, 'https://b.example/y', {
      lastError: 'http 503',
      lastOk: '100',
      nameCount: 10,
    });
    const rows = listListRows(db);
    assert.equal(rows[0]?.lastOk, '123456');
    assert.equal(rows[0]?.nameCount, 42);
    assert.equal(rows[1]?.lastError, 'http 503');
    // a full replace resets the status columns
    replaceListRows(db, [{ category: 'ads', url: 'https://c.example/z' }]);
    assert.deepEqual(listListRows(db), [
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

void test('syncListRows mirrors the catalog and keeps row status', () => {
  const db = openStore(':memory:');
  try {
    replaceListRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'ads', url: 'https://gone.example/z' },
    ]);
    setListStatus(db, 'https://a.example/x', {
      lastError: 'http 503',
      lastOk: '100',
      nameCount: 42,
    });
    syncListRows(
      db,
      new Map([
        ['https://a.example/x', 'threat' as const], // category change
        ['https://b.example/y', 'ads' as const], // missing → insert
      ]),
    );
    // the kept row's category updated; its status fields untouched —
    // the removed url is gone entirely
    assert.deepEqual(listListRows(db), [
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

void test('openStore migrates a legacy store: profiles.ecs/.path drop, rows stay', () => {
  const path = tmpDb();
  // the pre-C2-2 profiles shape — ecs TEXT NOT NULL between sni and
  // acct, path between dl and sni (the column lived on until P7)
  const old = new DatabaseSync(path);
  try {
    old.exec(`
      CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL);
      CREATE TABLE profiles (
        seq INTEGER PRIMARY KEY,
        user TEXT NOT NULL REFERENCES users (user),
        profile TEXT NOT NULL,
        dl TEXT NOT NULL,
        path TEXT NOT NULL,
        sni TEXT NOT NULL,
        ecs TEXT NOT NULL,
        acct TEXT NOT NULL,
        stats_off INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX profiles_user_profile ON profiles (user, profile);
      INSERT INTO users (user, acct) VALUES ('u_old', 'a_old');
      INSERT INTO profiles (user, profile, dl, path, sni, ecs, acct, stats_off)
        VALUES ('u_old', 'default', 'd1', '/p1', 's1', '10.200.1.1/32', 'a_old', 0);
    `);
  } finally {
    old.close();
  }
  const db = openStore(path);
  try {
    const cols = db
      .prepare("SELECT name FROM pragma_table_info('profiles') ORDER BY cid")
      .all()
      .map((r) => String(r.name));
    assert.equal(cols.includes('ecs'), false);
    assert.equal(cols.includes('path'), false);
    assert.equal(cols.includes('threatlog_off'), true);
    const rows = listProfileRows(db);
    assert.deepEqual(rows, [
      {
        acct: 'a_old',
        dl: 'd1',
        profile: 'default',
        sni: 's1',
        statsOff: false,
        threatlogOff: false,
        user: 'u_old',
      },
    ]);
    // the rest of the schema applied around the surviving table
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
});

void test('openStore sweeps orphaned own_domains rows, keeps live targets', () => {
  const path = tmpDb();
  const db = openStore(path);
  try {
    replaceStoreRows(db, ROWS);
    // leftovers of deleted targets (drops before they rode the entity
    // transaction, or hand SQL) and a row of an unknown level
    const row = {
      action: 'deny' as const,
      comment: 'own',
      kind: 'exact' as const,
      name: 'stale.example.com',
    };
    insertOwnDomainRow(db, { ...row, level: 'user', target: 'ghost' });
    insertOwnDomainRow(db, { ...row, level: 'profile', target: 'ghost/x' });
    insertOwnDomainRow(db, {
      ...row,
      level: 'profile',
      target: 'a1x_liisa/gone',
    });
    insertOwnDomainRow(db, { ...row, level: 'account', target: 'z9z' });
    // 'service' is outside OwnDomainLevel — raw insert like a leftover
    // from before the level was removed
    db.prepare(
      'INSERT INTO own_domains (level, target, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
    ).run('service', '_', 'old.example.com', 'exact', 'deny', '');
    // live targets survive: the level's mapped entity row exists
    insertOwnDomainRow(db, { ...row, level: 'user', target: 'a1x_liisa' });
    insertOwnDomainRow(db, {
      ...row,
      level: 'profile',
      target: 'a1x_liisa/kids',
    });
    insertOwnDomainRow(db, { ...row, level: 'account', target: 'a1x' });
    assert.equal(listOwnDomainRows(db).length, 8);
  } finally {
    db.close();
  }
  // the sweep runs on open — a second connection sees the result
  const db2 = openStore(path);
  try {
    assert.deepEqual(
      listOwnDomainRows(db2).map((r) => `${r.level}:${r.target}`),
      ['account:a1x', 'profile:a1x_liisa/kids', 'user:a1x_liisa'],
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
    // a second replace swaps the whole table (the replaceListRows shape)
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
    upsertScanEntryRow(db, row);
    assert.deepEqual(listScanEntryRows(db), [row]);
    // active + unexpired at now=1500, expired at now=2000 (expires_ms <= now)
    assert.deepEqual(
      listActiveScanEntryRows(db, 1500).map((r) => r.host),
      ['scam.example.com'],
    );
    assert.equal(listActiveScanEntryRows(db, 2000).length, 0);
    // a re-add keeps the original first_seen_ms but resets state,
    // validated/expires and the other mutable fields
    upsertScanEntryRow(db, {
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
    assert.equal(countExpiredScanEntries(db, 99999), 0);
    assert.equal(expireScanEntryRows(db, 99999), 0);
    // a re-add re-arms a closed row to active
    upsertScanEntryRow(db, { ...row, expiresMs: 3000 });
    assert.equal(listScanEntryRows(db)[0]?.state, 'active');
  } finally {
    db.close();
  }
});

void test('expireScanEntryRows flips only active rows past expiry', () => {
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
    upsertScanEntryRow(db, {
      ...base,
      expiresMs: 500,
      host: 'old.example.com',
    });
    upsertScanEntryRow(db, {
      ...base,
      expiresMs: 1000,
      host: 'edge.example.com',
    });
    upsertScanEntryRow(db, {
      ...base,
      expiresMs: 5000,
      host: 'live.example.com',
    });
    closeScanEntryRow(db, 'edge.example.com');
    assert.equal(countExpiredScanEntries(db, 1000), 1); // only old
    assert.equal(expireScanEntryRows(db, 1000), 1);
    assert.deepEqual(
      listScanEntryRows(db).map((r) => `${r.host}:${r.state}`),
      [
        'edge.example.com:closed',
        'live.example.com:active',
        'old.example.com:expired',
      ],
    );
    // the edge row at exactly now is expired too once active
    upsertScanEntryRow(db, {
      ...base,
      expiresMs: 1000,
      host: 'exact.example.com',
    });
    assert.equal(countExpiredScanEntries(db, 1000), 1);
    assert.equal(expireScanEntryRows(db, 1000), 1);
    assert.equal(
      listScanEntryRows(db).find((r) => r.host === 'exact.example.com')?.state,
      'expired',
    );
    // nothing left to flip
    assert.equal(countExpiredScanEntries(db, 1000), 0);
    assert.equal(expireScanEntryRows(db, 1000), 0);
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
