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
import {
  getProfileRow,
  getUserRow,
  openStore,
} from '../../../core/store/db.ts';
import { parseAccountRows } from '../../../core/store/import.ts';
import {
  bin,
  cpHandler,
  doh200,
  errText,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  installHandler,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  outText,
  seedStore,
} from '../../helpers.ts';

// lifecycle deps on the ctx hooks (production defaults are fetch /
// node:https / timers setTimeout — tests never reach them)
const lifeCtx = (ctx: ServerContext) => {
  ctx.dohProbe = doh200;
  ctx.sleep = noSleep;
};

void test('add-profile new user happy path', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = lifeRunner();
  ctx.runner = runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // a1x_new has no rows → acct from arg3; ECS = next free user number
  // (max is 10.200.2.1 → n=2 → next 3 → 200.3) + first octet
  assert.equal(await runMain(main, ctx, ['a1x_new', 'vpn', 'a1x'], io), 0);
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.match(
    usersLua,
    /\{ user="a1x_new", profile="vpn", dl="p-[0-9a-f]{16}", path="\/dns-[0-9a-f]{16}", sni="[0-9a-f]{16}\.example\.com", ecs="10\.200\.3\.1\/32", acct="a1x" \},/,
  );
  const text = outText(out);
  assert.ok(
    text.includes('profile vpn added to user a1x_new (ECS 10.200.3.1/32)\n'),
  );
  assert.ok(text.includes('DoH test: HTTP 200 (expected 200)\n'));
  assert.ok(text.includes('DoT test: 192.0.2.1\n'));
  assert.match(text, /DoH: {5}https:\/\/example\.com\/dns-[0-9a-f]{16}\n/);
  assert.match(text, /DoT: {5}[0-9a-f]{16}\.example\.com\n/);
  assert.match(
    text,
    /profile: https:\/\/example\.com\/p-[0-9a-f]{16}\/nxd_doh\.mobileconfig\n$/,
  );
});

void test('add-profile existing user reuses acct and ecs', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  // 'liisa' resolves to a1x_liisa; acct comes from her rows; ECS keeps
  // her X.Y (200.1) and takes the next free octet (3)
  assert.equal(await runMain(main, ctx, ['liisa', 'ads'], io), 0);
  assert.equal(errText(err), '');
  assert.ok(readFileSync(ctx.usersLua, 'utf8').includes('ecs="10.200.1.3/32"'));
  // arg3 mismatch → belongs-to error before anything is written
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'newp', 'b2y'], i2), 1);
  assert.equal(errText(e2), 'user a1x_liisa belongs to account a1x\n');
});

void test('add-profile validation errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: add-profile <user> [profile] [account]\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['Liisa'], io), 1);
  assert.equal(errText(err), 'invalid name: Liisa\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'Bad_Name'], io), 1);
  assert.equal(errText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'all'], io), 1);
  assert.equal(errText(err), '"all" is reserved (user-level own domains)\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  assert.equal(errText(err), 'profile kids already exists\n');
  err.length = 0;
  // new user without acct arg3
  assert.equal(await runMain(main, ctx, ['a1x_new'], io), 1);
  assert.equal(errText(err), 'new user: give the account as third argument\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x_new', 'vpn', 'ghost'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
  err.length = 0;
  // 'service' is the service-level own-domain target (C2-1) — a new
  // user id ending with it is refused
  assert.equal(await runMain(main, ctx, ['x_service', 'vpn', 'a1x'], io), 1);
  assert.equal(
    errText(err),
    '"service" is reserved (service-wide own domains)\n',
  );
});

void test('add-profile quota errors', async () => {
  // profile limit: a1x already has 3 profiles; max_profiles=3 → reached
  // (account quotas live in the store since b2-2 — seed a tight row set)
  const tight = fixtureRows({
    accounts: parseAccountRows(
      FIXTURE.accountsLua.replace('max_profiles=20', 'max_profiles=3'),
    ),
  });
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  seedStore(ctx, tight);
  ctx.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'vpn'], io), 1);
  assert.equal(errText(err), 'profile limit reached for a1x (3/3)\n');
  // out of users: a user at the last ECS number exhausts the space
  const full = `return {\n  { user="a1x_last", profile="default", dl="p-1", path="/p", sni="s", ecs="10.233.254.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx2 } = fixtureCtx({ usersLua: full });
  ctx2.runner = lifeRunner().runner;
  lifeCtx(ctx2);
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx2, ['a1x_new', 'vpn', 'a1x'], i2), 1);
  assert.equal(errText(e2), 'out of users\n');
  // out of addresses: user already at octet 254
  const oct = `return {\n  { user="a1x_liisa", profile="default", dl="p-1", path="/p", sni="s", ecs="10.200.1.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx3 } = fixtureCtx({ usersLua: oct });
  ctx3.runner = lifeRunner().runner;
  lifeCtx(ctx3);
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx3, ['liisa', 'vpn'], i3), 1);
  assert.equal(errText(e3), 'out of addresses for this user\n');
});

void test('add-profile post-commit failure rolls back the row', async () => {
  const before = LIFE_USERS;
  // updateProfile failure → compensating delete + 'failed, restoring
  // old files' + 1 (the old ERR trap's restore, now a second txn)
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = makeRunner({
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
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before);
  assert.equal(errText(err), 'failed, restoring old files\n');
  assert.equal(outText(out), '');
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
  const { ctx: ctx3 } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx3.runner = lifeRunner().runner;
  ctx3.dohProbe = () =>
    Promise.reject(new ExecError({ argv: ['curl'], code: 7, signal: null }));
  ctx3.sleep = noSleep;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx3, ['a1x_new', 'vpn', 'a1x'], i3), 1);
  assert.equal(readFileSync(ctx3.usersLua, 'utf8'), before);
  assert.equal(errText(e3), 'failed, restoring old files\n');
});
