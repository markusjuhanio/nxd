// Tests for core/store/publish.ts — writeStore, the one store write
// path: BEGIN IMMEDIATE commit → data.log audit → users.cdb+config.cdb
// bundle republish, plus appendDataAudit's line format. Since C2-2 the
// generated .lua publish is gone; the tests that covered it moved out
// with the machinery.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { lookupCdbValue, parseCdbImage } from '../../../core/cdb/read.ts';
import { decodeUserRecord } from '../../../core/cdb/records.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  appendDataAudit,
  buildConfigCdbEntries,
  publishFullCdbBundle,
  publishUsersAndConfigCdb,
  writeStore,
} from '../../../core/store/publish.ts';
import { loadStoreRows } from '../../../core/store/rows.ts';
import { setLimitRow } from '../../../core/store/tables/limits.ts';
import { replaceSafesearchRows } from '../../../core/store/tables/safesearch.ts';
import { fixtureCtx, makeRunner } from '../../helpers.ts';

void test('writeStore commits, audits once, then republishes the bundle', async () => {
  const { ctx } = fixtureCtx();
  const value = await writeStore(
    ctx,
    (db) => {
      setLimitRow(db, { acct: 'a1x', scope: 'user', user: 'newbie' }, '42');
      return 'ret';
    },
    { audit: 'rate-limit a1x newbie 42' },
  );
  assert.equal(value, 'ret');
  // first publish is v1 (blocklist.cdb is a lists-update member; it
  // carries over once a version holds it)
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'users.cdb')));
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'config.cdb')));
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / rate-limit a1x newbie 42\n$/);
  // the row is committed — visible from a fresh connection
  const db = openStore(ctx.dataDb);
  try {
    const rows = loadStoreRows(db);
    assert.ok(
      rows.limits.some(
        (l) =>
          l.scope === 'user' &&
          l.acct === 'a1x' &&
          l.user === 'newbie' &&
          l.value === '42',
      ),
    );
  } finally {
    db.close();
  }
});

void test('writeStore rolls back on mutation throw — no audit, no publish', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, { acct: 'a1x', scope: 'user', user: 'ghost' }, '1');
        throw new Error('boom');
      },
      { audit: 'rate-limit a1x ghost 1' },
    ),
    /boom/,
  );
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(
      loadStoreRows(db).limits.some((l) => l.user === 'ghost'),
      false,
    );
  } finally {
    db.close();
  }
});

void test('writeStore keeps the audit line when publish fails', async () => {
  const { ctx } = fixtureCtx();
  // install denied → the bundle publish throws after the commit and the
  // audit append already ran
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1, stderr: 'install: denied\n' }),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, { acct: 'a1x', scope: 'user', user: 'newbie' }, '42');
      },
      { audit: 'rate-limit a1x newbie 42' },
    ),
  );
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / rate-limit a1x newbie 42\n$/);
  const db = openStore(ctx.dataDb);
  try {
    assert.ok(
      loadStoreRows(db).limits.some(
        (l) => l.scope === 'user' && l.user === 'newbie' && l.value === '42',
      ),
    );
  } finally {
    db.close();
  }
});

void test('writeStore maps a busy store to NxdError', async () => {
  const { ctx } = fixtureCtx();
  const holder = openStore(ctx.dataDb);
  try {
    holder.exec('BEGIN IMMEDIATE');
    await assert.rejects(
      writeStore(ctx, () => 'never', { audit: 'a' }),
      (err: unknown) => {
        assert.ok(err instanceof NxdError);
        assert.match(err.message, /busy/);
        return true;
      },
    );
    holder.exec('ROLLBACK');
  } finally {
    holder.close();
  }
});

// ---------- appendDataAudit (was core/store/audit.ts) ----------

const auditLines = (ctx: { adminAuditDir: string }): string[] => {
  const p = join(ctx.adminAuditDir, 'data.log');
  return existsSync(p) ? readFileSync(p, 'utf8').trimEnd().split('\n') : [];
};

void test('appends an ISO local timestamp, actor and action to data.log', () => {
  const { ctx } = fixtureCtx();
  appendDataAudit(ctx, 'rate-limit @a1x 200');
  const lines = auditLines(ctx);
  assert.equal(lines.length, 1);
  // 2026-11-14T12:00:00+02:00 <actor> rate-limit @a1x 200
  assert.match(
    lines[0],
    /^2026-11-14T12:00:00[+-]\d{2}:\d{2} \S+ rate-limit @a1x 200$/,
  );
});

void test('actor is SUDO_USER, then USER, then unknown', () => {
  const saved = {
    SUDO_USER: process.env.SUDO_USER,
    USER: process.env.USER,
  };
  try {
    const { ctx } = fixtureCtx();
    process.env.SUDO_USER = 'sudoer';
    process.env.USER = 'plain';
    appendDataAudit(ctx, 'a');
    process.env.SUDO_USER = '';
    appendDataAudit(ctx, 'b');
    Reflect.deleteProperty(process.env, 'SUDO_USER');
    Reflect.deleteProperty(process.env, 'USER');
    appendDataAudit(ctx, 'c');
    const actors = auditLines(ctx).map((l) => l.split(' ')[1]);
    assert.deepEqual(actors, ['sudoer', 'plain', 'unknown']);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        Reflect.deleteProperty(process.env, k);
      } else {
        process.env[k] = v;
      }
    }
  }
});

void test('CR/LF inside actor or what is stripped — the log stays one line', () => {
  const saved = process.env.SUDO_USER;
  try {
    const { ctx } = fixtureCtx();
    process.env.SUDO_USER = 'su\ndoer';
    appendDataAudit(ctx, 'add-profile a1x/liisa kids\r\nforged line');
    const lines = auditLines(ctx);
    assert.equal(lines.length, 1);
    assert.match(
      lines[0],
      /^2026-11-14T12:00:00[+-]\d{2}:\d{2} sudoer add-profile a1x\/liisa kidsforged line$/,
    );
  } finally {
    if (saved === undefined) {
      Reflect.deleteProperty(process.env, 'SUDO_USER');
    } else {
      process.env.SUDO_USER = saved;
    }
  }
});

void test('creates adminAuditDir when missing', () => {
  const { ctx } = fixtureCtx();
  // fixtureCtx's makeCtx does not create adminAuditDir — remove it if a
  // previous append created it, then append must mkdir it.
  rmSync(ctx.adminAuditDir, { force: true, recursive: true });
  assert.equal(existsSync(ctx.adminAuditDir), false);
  appendDataAudit(ctx, 'x');
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), true);
});

void test('buildConfigCdbEntries emits the four key families', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    replaceSafesearchRows(db, [
      { ips: '204.79.197.220', target: 'strict.bing.com' },
    ]);
    const { entries, keys } = buildConfigCdbEntries(db);
    const map = new Map(
      entries.map((e) => [
        Buffer.from(e.key).toString('utf8'),
        Buffer.from(e.value).toString('utf8'),
      ]),
    );
    assert.equal(keys, entries.length);
    // _ip limit → `ip`
    assert.equal(map.get('ip'), '50');
    // the safesearch table → `safe/<target>` with the ip list verbatim
    assert.equal(map.get('safe/strict.bing.com'), '204.79.197.220');
    // the debug expiry → `dbg/<user>`
    assert.equal(map.get('dbg/a1x/liisa'), '1893456000');
    // the keep-set: _all + every stats-on profile (matti is stats=false)
    assert.equal(
      map.get('statkeys'),
      '_all,a1x/liisa/default,a1x/liisa/kids,b2y/anna/default',
    );
    assert.equal(map.size, 4);
  } finally {
    db.close();
  }
});

void test('buildConfigCdbEntries with an empty safesearch table has no safe/ keys', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    const { entries } = buildConfigCdbEntries(db);
    const names = entries.map((e) => Buffer.from(e.key).toString('utf8'));
    assert.ok(!names.some((k) => k.startsWith('safe/')));
  } finally {
    db.close();
  }
});

void test('publishUsersAndConfigCdb lands users+config in one version', async () => {
  const { ctx } = fixtureCtx();
  // the bundle publish runs install/cp — fixtureCtx already wires the
  // handler runner for exactly this
  const db = openStore(ctx.dataDb);
  try {
    const r = await publishUsersAndConfigCdb(ctx, db);
    assert.equal(r.status, 'published');
    assert.equal(r.version, 1);
    assert.equal(r.users, 8); // 4 profiles × sni+u/ keys (path is gone)
    assert.equal(r.config, 3); // ip + dbg/a1x/liisa + statkeys
  } finally {
    db.close();
  }
  for (const f of ['users.cdb', 'config.cdb', 'MANIFEST']) {
    assert.ok(existsSync(join(ctx.bundleDir, 'current', f)), f);
  }
  // the u/ alias key resolves to the same v1 record shape
  const cdb = parseCdbImage(
    readFileSync(join(ctx.bundleDir, 'current', 'users.cdb')),
  );
  const got = lookupCdbValue(cdb, Buffer.from('u/a1x/liisa/default'));
  assert.ok(got !== null);
  assert.equal(decodeUserRecord(got).profile, 'default');
  // a repeat of the same inputs is `unchanged`
  const db2 = openStore(ctx.dataDb);
  try {
    const r2 = await publishUsersAndConfigCdb(ctx, db2);
    assert.equal(r2.status, 'unchanged');
    assert.equal(r2.version, 1);
  } finally {
    db2.close();
  }
});

void test('publishUsersAndConfigCdb picks up new safesearch rows in one version', async () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    await publishUsersAndConfigCdb(ctx, db);
    // safesearch rows arriving later → a new version holding the key,
    // users.cdb carried over by hard link
    replaceSafesearchRows(db, [
      { ips: '204.79.197.220', target: 'strict.bing.com' },
    ]);
    const r = await publishUsersAndConfigCdb(ctx, db);
    assert.equal(r.status, 'published');
    assert.equal(r.version, 2);
    assert.equal(r.config, 4);
  } finally {
    db.close();
  }
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'users.cdb')));
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'config.cdb')));
  // the safe/ key landed in the new config.cdb
  const cdb = parseCdbImage(
    readFileSync(join(ctx.bundleDir, 'current', 'config.cdb')),
  );
  assert.equal(
    lookupCdbValue(cdb, Buffer.from('safe/strict.bing.com'))?.toString('utf8'),
    '204.79.197.220',
  );
});

void test('publishFullCdbBundle returns the three member summaries', async () => {
  const { ctx } = fixtureCtx();
  const r = await publishFullCdbBundle(ctx);
  assert.equal(r.result.status, 'published');
  assert.equal(r.result.version, 1);
  assert.equal(r.users.keys, 8);
  assert.equal(r.config.keys, 3);
  assert.equal(r.blocklist.names, 0); // empty lists table in the fixture
  for (const f of ['blocklist.cdb', 'users.cdb', 'config.cdb', 'MANIFEST']) {
    assert.ok(existsSync(join(ctx.bundleDir, 'current', f)), f);
  }
});
