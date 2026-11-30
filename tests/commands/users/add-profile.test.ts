// Tests for commands/users/add-profile.ts — exact stdout/stderr/exit
// code via runMain. Deps inject through the ctx hooks (runner,
// dohProbe, sleep); random hexes come from node:crypto now, so row
// values assert the shape, not the value.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { main } from '../../../commands/users/add-profile.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { openStore } from '../../../core/store/db.ts';
import { getProfileRow, getUserRow } from '../../../core/store/entities.ts';
import {
  bin,
  cpHandler,
  doh200,
  dotIps,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  installHandler,
  LIFE_PROFILES,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// lifecycle deps on the ctx hooks (production defaults are fetch /
// node:http2 / node:tls dotQuery / timers setTimeout — tests never
// reach them)
const lifeCtx = (ctx: ServerContext) => {
  ctx.deps.dohProbe = doh200;
  ctx.deps.dotQuery = dotIps(['192.0.2.1']);
  ctx.deps.sleep = noSleep;
};

void test('add-profile new user happy path', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  const { runner } = lifeRunner();
  ctx.deps.runner = runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // a1x_new has no rows → acct from arg3
  assert.equal(await runMain(main, ctx, ['a1x_new', 'vpn', 'a1x'], io), 0);
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    const row = getProfileRow(db, 'a1x_new', 'vpn');
    assert.ok(row !== null);
    assert.match(row.dl, /^p-[0-9a-f]{16}$/);
    assert.match(row.sni, /^[0-9a-f]{16}\.example\.com$/);
    assert.equal(row.acct, 'a1x');
  } finally {
    db.close();
  }
  const text = stdoutText(out);
  assert.ok(text.includes('profile vpn added to user a1x_new\n'));
  assert.ok(text.includes('DoH test: HTTP 200 (expected 200)\n'));
  assert.ok(text.includes('DoT test: 192.0.2.1\n'));
  // the DoH URL is built from the profile's SNI since roadmap 4f
  assert.match(
    text,
    /DoH: {5}https:\/\/[0-9a-f]{16}\.example\.com\/dns-query\n/,
  );
  assert.match(text, /DoT: {5}[0-9a-f]{16}\.example\.com\n/);
  assert.match(
    text,
    /profile: https:\/\/example\.com\/p-[0-9a-f]{16}\/nxd_doh\.mobileconfig\n$/,
  );
});

void test('add-profile existing user reuses acct', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  // 'liisa' resolves to a1x_liisa; acct comes from her rows
  assert.equal(await runMain(main, ctx, ['liisa', 'ads'], io), 0);
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x_liisa', 'ads')?.acct, 'a1x');
  } finally {
    db.close();
  }
  // arg3 mismatch → belongs-to error before anything is written
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'newp', 'b2y'], i2), 1);
  assert.equal(stderrText(e2), 'user a1x_liisa belongs to account a1x\n');
});

void test('add-profile validation errors', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: add-profile <user> [profile] [account]\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['Liisa'], io), 1);
  assert.equal(stderrText(err), 'invalid name: Liisa\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'Bad_Name'], io), 1);
  assert.equal(stderrText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'all'], io), 1);
  assert.equal(stderrText(err), '"all" is reserved (user-level own domains)\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  assert.equal(stderrText(err), 'profile kids already exists\n');
  err.length = 0;
  // new user without acct arg3
  assert.equal(await runMain(main, ctx, ['a1x_new'], io), 1);
  assert.equal(
    stderrText(err),
    'new user: give the account as third argument\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x_new', 'vpn', 'ghost'], io), 1);
  assert.equal(stderrText(err), 'unknown account: ghost\n');
});

void test('add-profile accepts a service-shadowing user id', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // 'service'/'*_service' are plain user names again — the service
  // own-domain level is gone
  assert.equal(await runMain(main, ctx, ['x_service', 'vpn', 'a1x'], io), 0);
  assert.equal(stderrText(err), '');
  assert.ok(stdoutText(out).includes('profile vpn added to user x_service\n'));
});

void test('add-profile quota errors', async () => {
  // profile limit: a1x already has 3 profiles; max_profiles=3 → reached
  // (account quotas live in the store — seed a tight row set)
  const tight = fixtureRows({
    accounts: [
      { ...FIXTURE.accounts[0], maxProfiles: '3' },
      FIXTURE.accounts[1],
    ],
  });
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedStore(ctx, tight);
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'vpn'], io), 1);
  assert.equal(stderrText(err), 'profile limit reached for a1x (3/3)\n');
});

void test('add-profile post-commit failure rolls back the row', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  // updateProfile failure → compensating delete + 'failed, restoring
  // old files' + 1 (the old ERR trap's restore, now a second txn)
  ctx.deps.runner = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    // updateProfile's -d mkdir fails; the bundle's own -d steps under
    // bundleDir must still work or writeStore dies before updateProfile
    [bin.install]: (argv) =>
      argv.includes('-d') && !(argv.at(-1) ?? '').startsWith(ctx.bundleDir)
        ? { code: 1 }
        : installHandler(argv),
    [bin.openssl]: opensslSeq(),
  }).runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_new', 'vpn', 'a1x'], io), 1);
  assert.equal(stderrText(err), 'failed, restoring old files\n');
  assert.equal(stdoutText(out), '');
  // the store lost both rows — the profile and the profile-less user —
  // and the compensating delete left its own audit line
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getUserRow(db, 'a1x_new'), null);
    assert.equal(getProfileRow(db, 'a1x_new', 'vpn'), null);
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / add-profile a1x_new vpn rollback\n$/);
  // dohProbe transport failure → the secret-bearing ExecError argv is
  // wrapped too: 'failed, restoring old files' + exit 1 (was curl's 7)
  const { ctx: ctx3 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx3.deps.runner = lifeRunner().runner;
  ctx3.deps.dohProbe = () =>
    Promise.reject(new ExecError({ argv: ['curl'], code: 7, signal: null }));
  ctx3.deps.sleep = noSleep;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx3, ['a1x_new', 'vpn', 'a1x'], i3), 1);
  assert.equal(stderrText(e3), 'failed, restoring old files\n');
  const db3 = openStore(ctx3.dataDb);
  try {
    assert.equal(getUserRow(db3, 'a1x_new'), null);
    assert.equal(getProfileRow(db3, 'a1x_new', 'vpn'), null);
  } finally {
    db3.close();
  }
});
