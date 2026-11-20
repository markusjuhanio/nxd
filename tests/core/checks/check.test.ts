// Tests for core/checks/check.ts — getCheck's typed data on a degraded
// run (the report layout lives in tests/commands/checks/check-all.test.ts).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getCheck } from '../../../core/checks/check.ts';
import {
  openStore,
  replaceListRows,
  setListStatus,
} from '../../../core/store/db.ts';
import {
  bin,
  dropStore,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;
// drift-clean state: the render sorts limits.lua, so only the sorted
// fixture text matches the store's output byte-for-byte
const CLEAN = { limitsLua: FIXTURE.limitsSortedLua };

void test('getCheck degraded run → typed data', async () => {
  const { ctx } = fixtureCtx(CLEAN);
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.runner = runner;
  ctx.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const d = await getCheck(ctx);
  // the four services all down under the empty catch-all
  assert.deepEqual(d.servicesDown, [
    'caddy',
    'dnsdist',
    'unbound',
    'pihole-FTL',
  ]);
  assert.ok(d.warn.includes('services'));
  // no cert files → 'cert' + 'dot-cert'; empty meminfo/journal paths ok
  assert.ok(d.warn.includes('cert'));
  assert.ok(d.warn.includes('dot-cert'));
  // the fixture lua counts: 3 users, 4 profile rows, 2 accounts
  assert.deepEqual(d.counts, { accounts: 2, profiles: 4, users: 3 });
  // no baseline → no-baseline result, 'files' warn
  assert.equal(d.files.kind, 'no-baseline');
  assert.ok(d.warn.includes('files'));
  // the missing update snapshot was refreshed through ctx.updateFetch
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  const text = readFileSync(statusFile, 'utf8');
  assert.match(text, /^TS=\d+/m);
  // caddy cur '' → ERR caddy; no piholeVersions → the three pihole ERRs
  assert.equal(d.updates?.err, 'caddy pihole-core pihole-web pihole-ftl');
  assert.ok(d.warn.includes('update-check'));
  // rsyslog active → no admin-log warn
  assert.ok(!d.warn.includes('admin-log'));
  // window data
  assert.equal(d.nowMs, NOW);
  assert.equal(d.sinceSec, Math.floor(NOW / 1000) - 86400);
  assert.equal(d.dropped, 0);
  assert.equal(d.dot.conns, 0);
});

// decision 2026-11-17 option b: TELEPORTER=missing in either status
// file adds one 'teleporter' warn next to the backup warns
void test('getCheck teleporter-missing flags → teleporter warn', async () => {
  const mk = () => {
    const { ctx } = fixtureCtx(CLEAN);
    mkdirSync(ctx.adminAuditDir, { recursive: true });
    const { runner } = makeRunner({
      '*': () => ({ stdout: '' }),
      [bin.journalctl]: () => ({ stdout: '' }),
      [bin.systemctl]: () => ({ stdout: 'active\n' }),
    });
    ctx.runner = runner;
    return ctx;
  };
  // the auto backup's flag alone suffices
  const c1 = mk();
  writeFileSync(
    join(c1.adminAuditDir, 'backup.status'),
    `TS=${Math.floor(NOW / 1000)}\nTELEPORTER=missing\n`,
  );
  const d1 = await getCheck(c1);
  assert.equal(d1.backup?.teleporterMissing, true);
  assert.ok(d1.warn.includes('teleporter'));
  assert.equal(d1.warn.filter((w) => w === 'teleporter').length, 1);
  // the manual flag does the same on its own
  const c2 = mk();
  writeFileSync(
    join(c2.adminAuditDir, 'manual-backup.status'),
    `TS=${Math.floor(NOW / 1000)}\nTELEPORTER=missing\n`,
  );
  const d2 = await getCheck(c2);
  assert.equal(d2.manualBackup?.teleporterMissing, true);
  assert.ok(d2.warn.includes('teleporter'));
});

// roadmap 2 b3-3 — the generated data files are verified against the
// store render; a byte mismatch is the lua-drift warn (the sorted
// limits fixture keeps the clean case drift-free so the flag is
// attributable to the corruption)
void test('getCheck generated-file drift → lua-drift warn', async () => {
  const { ctx } = fixtureCtx(CLEAN);
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.runner = runner;
  const clean = await getCheck(ctx);
  assert.ok(!clean.warn.includes('lua-drift'));
  // append a Lua comment — still a valid file, but not what the store
  // renders
  writeFileSync(ctx.debugLua, `${readFileSync(ctx.debugLua, 'utf8')}-- x\n`);
  const drifted = await getCheck(ctx);
  assert.ok(drifted.warn.includes('lua-drift'));
  // the counts come from the store render, not the file — unchanged
  assert.deepEqual(drifted.counts, { accounts: 2, profiles: 4, users: 3 });
});

// a missing store is nothing to verify against — no lua-drift warn and
// the readers degrade to empty like a missing file did (b3 rule)
void test('getCheck missing store → no lua-drift, degraded counts', async () => {
  const { ctx } = fixtureCtx(CLEAN);
  dropStore(ctx);
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.runner = runner;
  const d = await getCheck(ctx);
  assert.ok(!d.warn.includes('lua-drift'));
  assert.deepEqual(d.counts, { accounts: 0, profiles: 0, users: 0 });
});

// roadmap 2b A3 — the fetcher status joins the gravity age under the
// same 'lists' warn: an empty table, a failed download or a stale
// list all trip it; a missing store contributes nothing (null field)
void test('getCheck lists fetch status → CheckData.lists + lists warn', async () => {
  const { ctx } = fixtureCtx(CLEAN);
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
    [bin.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.runner = runner;
  const nowSec = Math.floor(NOW / 1000);
  // fixtureCtx's seeded store has an empty lists table → warn
  const d = await getCheck(ctx);
  assert.deepEqual(d.lists, {
    bad: 0,
    failed: 0,
    ok: 0,
    stale: 0,
    total: 0,
  });
  assert.ok(d.warn.includes('lists'));
  // one fresh ok row → the warn clears (gravity 1h ago is not late)
  const db = openStore(ctx.dataDb);
  try {
    replaceListRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'ads', url: 'https://b.example/y' },
    ]);
    setListStatus(db, 'https://a.example/x', {
      lastError: '',
      lastOk: String(nowSec - 3600),
      nameCount: 100,
    });
    setListStatus(db, 'https://b.example/y', {
      lastError: '',
      lastOk: String(nowSec - 7200),
      nameCount: 50,
    });
  } finally {
    db.close();
  }
  const d2 = await getCheck(ctx);
  assert.equal(d2.lists?.ok, 2);
  assert.ok(!d2.warn.includes('lists'));
  // a failed download trips the warn again (fresh last_ok stays)
  const db2 = openStore(ctx.dataDb);
  try {
    setListStatus(db2, 'https://a.example/x', {
      lastError: 'http 503',
      lastOk: String(nowSec - 3600),
      nameCount: 100,
    });
  } finally {
    db2.close();
  }
  const d3 = await getCheck(ctx);
  assert.equal(d3.lists?.failed, 1);
  assert.ok(d3.warn.includes('lists'));
});
