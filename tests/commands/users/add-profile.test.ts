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
import { getProfileRow, getUserRow } from '../../../core/store/tables/users.ts';
import {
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
  programPaths,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// lifecycle dependencies on the ctx hooks (production defaults are fetch /
// node:http2 / node:tls dotQuery / timers setTimeout — tests never
// reach them)
const lifeCtx = (ctx: ServerContext) => {
  ctx.dependencies.dohProbe = doh200;
  ctx.dependencies.dotQuery = dotIps(['192.0.2.1']);
  ctx.dependencies.sleep = noSleep;
};

void test('add-profile new user happy path', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  const { runner } = lifeRunner();
  ctx.dependencies.runner = runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // newbie has no rows → the users row is created under a1x
  assert.equal(await runMain(main, ctx, ['a1x', 'newbie', 'vpn'], io), 0);
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    const row = getProfileRow(db, 'a1x', 'newbie', 'vpn');
    assert.ok(row !== null);
    assert.match(row.dl, /^p-[0-9a-f]{16}$/);
    assert.match(row.sni, /^[0-9a-f]{16}\.example\.com$/);
    assert.equal(row.acct, 'a1x');
  } finally {
    db.close();
  }
  const text = stdoutText(out);
  assert.ok(text.includes('profile vpn added to user a1x/newbie\n'));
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

void test('add-profile existing user', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'ads'], io), 0);
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x', 'liisa', 'ads')?.acct, 'a1x');
  } finally {
    db.close();
  }
});

void test('add-profile validation errors', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: add-profile <account> <user> [profile]\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'Liisa'], io), 1);
  assert.equal(stderrText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'Bad_Name'], io), 1);
  assert.equal(stderrText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'all'], io), 1);
  assert.equal(stderrText(err), '"all" is reserved (user-level own domains)\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 1);
  assert.equal(stderrText(err), 'profile kids already exists\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['ghost', 'newbie', 'vpn'], io), 1);
  assert.equal(stderrText(err), 'unknown account: ghost\n');
});

void test('add-profile accepts a service-shadowing user name', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // 'service' is a plain user name — the service own-domain level is
  // gone
  assert.equal(await runMain(main, ctx, ['a1x', 'service', 'vpn'], io), 0);
  assert.equal(stderrText(err), '');
  assert.ok(
    stdoutText(out).includes('profile vpn added to user a1x/service\n'),
  );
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
  ctx.dependencies.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'vpn'], io), 1);
  assert.equal(stderrText(err), 'profile limit reached for a1x (3/3)\n');
});

void test('add-profile post-commit failure rolls back the row', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  // updateProfile failure → compensating delete + 'failed, restoring
  // old files' + 1 (the old ERR trap's restore, now a second txn)
  ctx.dependencies.runner = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.dnsdist]: () => ({}),
    // updateProfile's -d mkdir fails; the bundle's own -d steps under
    // bundleDir must still work or writeStore dies before updateProfile
    [programPaths.install]: (argv) =>
      argv.includes('-d') && !(argv.at(-1) ?? '').startsWith(ctx.bundleDir)
        ? { code: 1 }
        : installHandler(argv),
    [programPaths.openssl]: opensslSeq(),
  }).runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'newbie', 'vpn'], io), 1);
  assert.equal(stderrText(err), 'failed, restoring old files\n');
  assert.equal(stdoutText(out), '');
  // the store lost both rows — the profile and the profile-less user —
  // and the compensating delete left its own audit line
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getUserRow(db, 'a1x', 'newbie'), null);
    assert.equal(getProfileRow(db, 'a1x', 'newbie', 'vpn'), null);
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / add-profile a1x\/newbie vpn rollback\n$/);
  // dohProbe transport failure → the secret-bearing ExecError argv is
  // wrapped too: 'failed, restoring old files' + exit 1 (was curl's 7)
  const { ctx: ctx3 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx3.dependencies.runner = lifeRunner().runner;
  ctx3.dependencies.dohProbe = () =>
    Promise.reject(new ExecError({ argv: ['curl'], code: 7, signal: null }));
  ctx3.dependencies.sleep = noSleep;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx3, ['a1x', 'newbie', 'vpn'], i3), 1);
  assert.equal(stderrText(e3), 'failed, restoring old files\n');
  const db3 = openStore(ctx3.dataDb);
  try {
    assert.equal(getUserRow(db3, 'a1x', 'newbie'), null);
    assert.equal(getProfileRow(db3, 'a1x', 'newbie', 'vpn'), null);
  } finally {
    db3.close();
  }
});
