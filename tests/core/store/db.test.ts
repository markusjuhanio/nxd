// Tests for core/store/db.ts — schema, WAL/permissions, the
// BEGIN IMMEDIATE transaction wrapper, and the row replace/load round
// trip. Real SQLite on temp paths; ':memory:' covers the no-files case.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { StoreRows } from '../../../core/store/rows.ts';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  openStore,
  readStore,
  runStoreTransaction,
  snapshotStore,
} from '../../../core/store/db.ts';
import { loadStoreRows, replaceStoreRows } from '../../../core/store/rows.ts';
import {
  deleteAccountRow,
  getAccountRow,
  insertAccountRow,
  listAccountRows,
  setAccountQuotaRow,
} from '../../../core/store/tables/accounts.ts';
import {
  deleteDebugRows,
  insertDebugRow,
} from '../../../core/store/tables/debug.ts';
import {
  listListSourceRows,
  replaceListSourceRows,
  syncListSourceRows,
  updateListSourceStatus,
} from '../../../core/store/tables/lists.ts';
import {
  countOwnDomainRows,
  deleteOwnDomainRows,
  insertOwnDomainRow,
  listOwnDomainRows,
} from '../../../core/store/tables/own-domains.ts';
import {
  listSafesearchRows,
  replaceSafesearchRows,
} from '../../../core/store/tables/safesearch.ts';
import {
  deleteProfilelessUserRow,
  deleteProfileRows,
  getProfileRow,
  getUserRow,
  insertProfileRow,
  insertUserRow,
  listProfileRows,
  listUserRows,
  setProfileStatsOff,
  setProfileThreatlogOff,
  updateProfileCredentialField,
} from '../../../core/store/tables/users.ts';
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
      'partners',
      'profiles',
      'safesearch',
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

void test('openStore adds accounts.partner_id to a pre-partner store', () => {
  const path = tmpDb();
  // an old-shape store: the accounts table without partner_id and no
  // partners table — openStore must migrate it, not refuse it
  const old = new DatabaseSync(path);
  old.exec(
    'CREATE TABLE accounts (' +
      'seq INTEGER PRIMARY KEY, id TEXT NOT NULL, contact TEXT NOT NULL, ' +
      'max_users TEXT NOT NULL, max_profiles TEXT NOT NULL);' +
      'CREATE UNIQUE INDEX accounts_id ON accounts (id);' +
      'INSERT INTO accounts (id, contact, max_users, max_profiles) ' +
      "VALUES ('old1', 'o@e.com', '5', '20');",
  );
  old.close();

  const db = openStore(path);
  try {
    const columns = db
      .prepare("SELECT name FROM pragma_table_info('accounts')")
      .all()
      .map((r) => r.name);
    assert.ok(columns.includes('partner_id'));
    // the pre-existing row reads back with a null partner
    assert.equal(getAccountRow(db, 'old1')?.partnerId, null);
  } finally {
    db.close();
  }
  // a second open finds the column and does nothing
  const db2 = openStore(path);
  try {
    assert.equal(getAccountRow(db2, 'old1')?.partnerId, null);
  } finally {
    db2.close();
  }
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

void test('openStore refuses a pre-split store and leaves it untouched', () => {
  const path = tmpDb();
  const legacyDb = new DatabaseSync(path);
  try {
    // the composite shapes: users.user sole PK, limits.key — enough to
    // trip the detector on either check
    legacyDb.exec(`
      CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL);
      CREATE TABLE limits (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  } finally {
    legacyDb.close();
  }
  const before = readFileSync(path);
  assert.throws(() => openStore(path), /account\/user split/);
  assert.deepEqual(readFileSync(path), before);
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
          partners: [],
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
      partners: [],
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
      'partners',
      'profiles',
      'safesearch',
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
      partners: [],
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
      partnerId: null,
    });
    insertAccountRow(db, {
      contact: 'two@example.com',
      id: 'solo2',
      maxProfiles: '1',
      maxUsers: '1',
      partnerId: null,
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
      partnerId: null,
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
        partnerId: null,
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
