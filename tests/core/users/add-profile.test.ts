// Tests for core/users/add-profile.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { addProfile } from '../../../core/users/add-profile.ts';
import {
  bin,
  cpHandler,
  doh200,
  errText,
  FIXTURE,
  fixtureCtx,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  outText,
  piFake,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('add-profile new user happy path', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = lifeRunner();
  ctx.runner = runner;
  const { calls: piCalls, fetchFn } = piFake();
  const { err, io, out } = makeIo();
  // a1x_new has no rows → acct from arg3; ECS = next free user number
  // (max is 10.200.2.1 → n=2 → next 3 → 200.3) + first octet
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(
    usersLua.includes(
      '{ user="a1x_new", profile="vpn", dl="p-aaaabbbbccccdddd", ' +
        'path="/dns-0123456789abcdef", sni="fedcba9876543210.example.com", ' +
        'ecs="10.200.3.1/32", acct="a1x" },',
    ),
  );
  assert.equal(
    outText(out),
    [
      'profile vpn added to user a1x_new (ECS 10.200.3.1/32)',
      'Pi-hole group: none',
      'DoH test: HTTP 200 (expected 200)',
      'DoT test: 192.0.2.1',
      'DoH:     https://example.com/dns-0123456789abcdef',
      'DoT:     fedcba9876543210.example.com',
      'profile: https://example.com/p-aaaabbbbccccdddd/nxd_doh.mobileconfig',
      '',
    ].join('\n'),
  );
  // bare dnsdist --check-config (root — no sudo -u _dnsdist)
  const check = calls.find((c) => c.argv[0] === bin.dnsdist);
  assert.deepEqual(check?.argv, [
    bin.dnsdist,
    '--check-config',
    '-C',
    ctx.dnsdistConf,
  ]);
  // Pi-hole client add: ip without /32, group none → id 9, comment usr/prof
  const posts = piCalls.filter(
    (c) => c.url.endsWith('/clients') && c.init?.method === 'POST',
  );
  assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0]?.init?.body ?? ''), {
    client: '10.200.3.1',
    comment: 'a1x_new/vpn',
    groups: [9],
    name: 'a1x_new/vpn',
  });
});

void test('add-profile existing user reuses acct and ecs', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = lifeRunner();
  ctx.runner = runner;
  const { fetchFn } = piFake();
  const { err, io, out } = makeIo();
  // 'liisa' resolves to a1x_liisa; acct comes from her rows; ECS keeps
  // her X.Y (200.1) and takes the next free octet (3)
  assert.equal(
    await addProfile(ctx, ['liisa', 'ads'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('ecs="10.200.1.3/32"'));
  assert.ok(outText(out).includes('Pi-hole group: ads\n'));
  // arg3 mismatch → belongs-to error before anything is written
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx, ['liisa', 'newp', 'b2y'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(errText(e2), 'user a1x_liisa belongs to account a1x\n');
});

void test('add-profile validation errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addProfile(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: add-profile <user> [profile] [account]\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['Liisa'], io), 1);
  assert.equal(errText(err), 'invalid name: Liisa\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'Bad_Name'], io), 1);
  assert.equal(errText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'all'], io), 1);
  assert.equal(errText(err), '"all" is reserved (user-level own domains)\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(errText(err), 'profile kids already exists\n');
  err.length = 0;
  // new user without acct arg3
  assert.equal(await addProfile(ctx, ['a1x_new'], io), 1);
  assert.equal(errText(err), 'new user: give the account as third argument\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['a1x_new', 'vpn', 'ghost'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
});

void test('add-profile quota errors', async () => {
  // profile limit: a1x already has 3 profiles; max_profiles=3 → reached
  const tight = FIXTURE.accountsLua.replace(
    'max_profiles=20',
    'max_profiles=3',
  );
  const { ctx } = fixtureCtx({ accountsLua: tight, usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addProfile(ctx, ['liisa', 'vpn'], io), 1);
  assert.equal(errText(err), 'profile limit reached for a1x (3/3)\n');
  // out of users: a user at the last ECS number exhausts the space
  const full = `return {\n  { user="a1x_last", profile="default", dl="p-1", path="/p", sni="s", ecs="10.233.254.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx2 } = fixtureCtx({ usersLua: full });
  ctx2.runner = lifeRunner().runner;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2), 1);
  assert.equal(errText(e2), 'out of users\n');
  // out of addresses: user already at octet 254
  const oct = `return {\n  { user="a1x_liisa", profile="default", dl="p-1", path="/p", sni="s", ecs="10.200.1.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx3 } = fixtureCtx({ usersLua: oct });
  ctx3.runner = lifeRunner().runner;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await addProfile(ctx3, ['liisa', 'vpn'], i3), 1);
  assert.equal(errText(e3), 'out of addresses for this user\n');
});

void test('add-profile ERR trap restores users.lua', async () => {
  const before = LIFE_USERS;
  // dnsdist check fails → restore + exit 1
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner({ checkCode: 1 }).runner;
  const { fetchFn } = piFake();
  const { err, io, out } = makeIo();
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before);
  assert.equal(errText(err), 'failed, restoring old files\n');
  assert.equal(outText(out), '');
  // updateProfile failure → restore + its exit code
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner: r2 } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({}),
  });
  ctx2.runner = r2;
  const { io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(readFileSync(ctx2.usersLua, 'utf8'), before);
  // dohProbe transport failure → restore + curl-mapped code (7)
  const { ctx: ctx3 } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx3.runner = lifeRunner().runner;
  const { ExecError } = await import('../../../core/runtime/exec.ts');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(
    await addProfile(ctx3, ['a1x_new', 'vpn', 'a1x'], i3, {
      dohProbe: () =>
        Promise.reject(
          new ExecError({ argv: ['curl'], code: 7, signal: null }),
        ),
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    7,
  );
  assert.equal(readFileSync(ctx3.usersLua, 'utf8'), before);
  assert.equal(errText(e3), 'failed, restoring old files\n');
});

void test('add-profile post-trap failures keep the row', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { fetchFn } = piFake({ postStatus: 500 });
  const { err, io } = makeIo();
  // pihole-client add fails after the trap is disarmed → exit 1, row stays
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.ok(readFileSync(ctx.usersLua, 'utf8').includes('user="a1x_new"'));
  assert.ok(errText(err).includes('Pi-hole API error'));
});

void test('add-profile own-link outcomes drive reloadlists', async () => {
  // changes()=0 → NO reloadlists (bash [ "0" = 0 ] short-circuits ||)
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = lifeRunner({ changes: '0' });
  ctx.runner = runner;
  const { fetchFn } = piFake();
  const { io } = makeIo();
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.ok(!calls.some((c) => c.argv[0] === bin.pihole));
  // changes()=2 → reloadlists runs
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls: c2, runner: r2 } = lifeRunner({ changes: '2' });
  ctx2.runner = r2;
  const { io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.ok(c2.some((c) => c.argv[0] === bin.pihole));
});
