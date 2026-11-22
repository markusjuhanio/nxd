// Tests for core/system/bundle-build.ts — the stage-C1 publishers:
// configCdbEntries' key set (ip / safe/<target> / dbg/<user> /
// statkeys), publishUsersConfigCdb's two-member publish and
// publishConfigCdb's single-member refresh carrying the siblings over.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { cdbLookup, openCdb } from '../../../core/cdb/read.ts';
import { decodeUserRecord } from '../../../core/cdb/records.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  bundleBuild,
  configCdbEntries,
  publishConfigCdb,
  publishUsersConfigCdb,
} from '../../../core/system/bundle-build.ts';
import { fixtureCtx } from '../../helpers.ts';

void test('configCdbEntries emits the four key families', () => {
  const { ctx } = fixtureCtx();
  writeFileSync(
    ctx.safesearchLua,
    'return {\n  ["strict.bing.com"] = "204.79.197.220",\n}\n',
  );
  const db = openStore(ctx.dataDb);
  try {
    const { entries, keys } = configCdbEntries(ctx, db);
    const map = new Map(
      entries.map((e) => [
        Buffer.from(e.key).toString('utf8'),
        Buffer.from(e.value).toString('utf8'),
      ]),
    );
    assert.equal(keys, entries.length);
    // _ip limit → `ip`
    assert.equal(map.get('ip'), '50');
    // the deployed safesearch.lua → `safe/<target>` with the ip list
    assert.equal(map.get('safe/strict.bing.com'), '204.79.197.220');
    // the debug expiry → `dbg/<user>`
    assert.equal(map.get('dbg/a1x_liisa'), '1893456000');
    // the keep-set: _all + every stats-on profile (matti is stats=false)
    assert.equal(
      map.get('statkeys'),
      '_all,a1x_liisa/default,a1x_liisa/kids,b2y_anna/default',
    );
    assert.equal(map.size, 4);
  } finally {
    db.close();
  }
});

void test('configCdbEntries without safesearch.lua has no safe/ keys', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    const { entries } = configCdbEntries(ctx, db);
    const names = entries.map((e) => Buffer.from(e.key).toString('utf8'));
    assert.ok(!names.some((k) => k.startsWith('safe/')));
  } finally {
    db.close();
  }
});

void test('publishUsersConfigCdb lands users+config in one version', async () => {
  const { ctx } = fixtureCtx();
  // the bundle publish runs install/cp — fixtureCtx already wires the
  // handler runner for exactly this
  const db = openStore(ctx.dataDb);
  try {
    const r = await publishUsersConfigCdb(ctx, db);
    assert.equal(r.status, 'published');
    assert.equal(r.version, 1);
    assert.equal(r.users, 8); // 4 profiles × sni+u/ keys (path is gone)
    assert.equal(r.config, 3); // ip + dbg/a1x_liisa + statkeys
  } finally {
    db.close();
  }
  for (const f of ['users.cdb', 'config.cdb', 'MANIFEST']) {
    assert.ok(existsSync(join(ctx.bundleDir, 'current', f)), f);
  }
  // the u/ alias key resolves to the same v1 record shape
  const cdb = openCdb(
    readFileSync(join(ctx.bundleDir, 'current', 'users.cdb')),
  );
  const got = cdbLookup(cdb, Buffer.from('u/a1x_liisa/default'));
  assert.ok(got !== null);
  assert.equal(decodeUserRecord(got).profile, 'default');
  // a repeat of the same inputs is `unchanged`
  const db2 = openStore(ctx.dataDb);
  try {
    const r2 = await publishUsersConfigCdb(ctx, db2);
    assert.equal(r2.status, 'unchanged');
    assert.equal(r2.version, 1);
  } finally {
    db2.close();
  }
});

void test('publishConfigCdb refreshes config.cdb, siblings carry over', async () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    await publishUsersConfigCdb(ctx, db);
    // safesearch.lua arriving later → a new version holding the key,
    // users.cdb carried over by hard link
    writeFileSync(
      ctx.safesearchLua,
      'return {\n  ["strict.bing.com"] = "204.79.197.220",\n}\n',
    );
    const r = await publishConfigCdb(ctx, db);
    assert.equal(r.status, 'published');
    assert.equal(r.version, 2);
    assert.equal(r.keys, 4);
  } finally {
    db.close();
  }
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'users.cdb')));
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'config.cdb')));
});

void test('bundleBuild returns the three member summaries', async () => {
  const { ctx } = fixtureCtx();
  const r = await bundleBuild(ctx);
  assert.equal(r.result.status, 'published');
  assert.equal(r.result.version, 1);
  assert.equal(r.users.keys, 8);
  assert.equal(r.config.keys, 3);
  assert.equal(r.blocklist.names, 0); // empty lists table in the fixture
  for (const f of ['blocklist.cdb', 'users.cdb', 'config.cdb', 'MANIFEST']) {
    assert.ok(existsSync(join(ctx.bundleDir, 'current', f)), f);
  }
});
