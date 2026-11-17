// Tests for core/users/del-profile.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { delProfile } from '../../../core/users/del-profile.ts';
import {
  bin,
  errText,
  fixtureCtx,
  inText,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  outText,
  piFake,
} from '../../helpers.ts';

void test('del-profile happy path cleans everything', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner, txns } = lifeRunner({ groups: '0' });
  ctx.runner = runner;
  // profile dir + uuid state exist before deletion
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  writeFileSync(join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'), 'u1\nu2\n');
  const { calls: piCalls, fetchFn } = piFake();
  const { err, io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], io, fetchFn), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'deleted a1x_liisa/kids.\n');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(!usersLua.includes('profile="kids"'));
  assert.ok(usersLua.includes('profile="default"'));
  // mobileconfig dir + uuid state + .bak all gone
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.equal(
    existsSync(join(ctx.profileStateDir, 'a1x_liisa-kids.uuid')),
    false,
  );
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  // Pi-hole client DELETE for the ecs ip
  assert.ok(
    piCalls.some(
      (c) =>
        c.url.includes('/clients/10.200.1.2') && c.init?.method === 'DELETE',
    ),
  );
  // own groups absent → no drop transaction
  assert.equal(txns.length, 0);
});

void test('del-profile confirm outcomes and errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { fetchFn } = piFake();
  // 'n' → cancelled, row kept
  const { io: i1, out: o1 } = makeIo();
  i1.in = inText('n\n', true);
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], i1, fetchFn), 1);
  assert.equal(outText(o1), 'cancelled\n');
  // EOF without newline → silent exit 1 (bash read under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y');
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], i2, fetchFn), 1);
  assert.equal(outText(o2), '');
  assert.equal(errText(e2), '');
  // arg errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await delProfile(ctx, [], i3, fetchFn), 1);
  assert.equal(errText(e3), 'usage: del-profile <user> <profile>\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await delProfile(ctx, ['liisa', 'Bad'], i4, fetchFn), 1);
  assert.equal(errText(e4), 'invalid name: Bad\n');
  const { io: i5, out: o5 } = makeIo();
  assert.equal(await delProfile(ctx, ['liisa', 'nope'], i5, fetchFn), 1);
  assert.equal(outText(o5), 'profile not found: a1x_liisa/nope\n');
});

void test('del-profile check-config failure restores .bak', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner({ checkCode: 1 }).runner;
  const { io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(
    await delProfile(ctx, ['liisa', 'kids'], io, piFake().fetchFn),
    1,
  );
  // users.lua restored byte-for-byte via the real cp -p, .bak KEPT
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), LIFE_USERS);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), true);
  assert.equal(outText(out), 'config check failed, old file restored\n');
});

void test('del-profile own groups drop + reload when present', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner, txns } = lifeRunner({ groups: '1' });
  ctx.runner = runner;
  const { io } = makeIo();
  io.in = inText('yes\n');
  assert.equal(
    await delProfile(ctx, ['liisa', 'kids'], io, piFake().fetchFn),
    0,
  );
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
  assert.ok(calls.some((c) => c.argv[0] === bin.pihole)); // reloadlists
});
