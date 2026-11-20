// Tests for commands/users/del-profile.ts — exact stdout/stderr/exit
// code via runMain. The prompt lives in the command (confirm); error
// lines that bash printed on stdout ('profile not found', 'config
// check failed') are stderr now.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-profile.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
  openStore,
  readStore,
} from '../../../core/store/db.ts';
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
  const { calls: piCalls, fetchFn } = piFake();
  ctx.piFetch = fetchFn;
  // profile dir + uuid state exist before deletion
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  writeFileSync(join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'), 'u1\nu2\n');
  const { err, io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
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
  // Pi-hole client DELETE for the ecs ip (10.200.1.2 minus /32)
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
  ctx.piFetch = piFake().fetchFn;
  // 'n' → cancelled, row kept
  const { io: i1, out: o1 } = makeIo();
  i1.in = inText('n\n', true);
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], i1), 1);
  assert.equal(outText(o1), 'cancelled\n');
  // EOF without newline → silent exit 1 (bash read under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y');
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], i2), 1);
  assert.equal(outText(o2), '');
  assert.equal(errText(e2), '');
  // arg errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i3), 1);
  assert.equal(errText(e3), 'usage: del-profile <user> <profile>\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'Bad'], i4), 1);
  assert.equal(errText(e4), 'invalid name: Bad\n');
  // 'profile not found' is stderr now (was stdout in bash)
  const { err: e5, io: i5, out: o5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'nope'], i5), 1);
  assert.equal(errText(e5), 'profile not found: a1x_liisa/nope\n');
  assert.equal(outText(o5), '');
});

void test('del-profile post-commit failure keeps the deletion', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // the own-domain drop fails after the store txn committed — the row
  // stays deleted (no .bak restore exists anymore)
  const { runner } = lifeRunner({ dropCode: 1, groups: '1' });
  ctx.runner = runner;
  ctx.piFetch = piFake().fetchFn;
  const { err, io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(!usersLua.includes('profile="kids"'));
  assert.ok(usersLua.includes('profile="default"'));
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.notEqual(errText(err), '');
  assert.equal(outText(out), '');
});

void test('del-profile own groups drop + reload when present', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // roadmap 2b A2 — the store mirror rows the drop should remove
  const seed = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(seed, {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/kids',
    });
    insertOwnDomainRow(seed, {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    });
  } finally {
    seed.close();
  }
  const { calls, runner, txns } = lifeRunner({ groups: '1' });
  ctx.runner = runner;
  ctx.piFetch = piFake().fetchFn;
  const { io } = makeIo();
  io.in = inText('yes\n');
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
  assert.ok(calls.some((c) => c.argv[0] === bin.pihole)); // reloadlists
  // ownStoreDrop ran inside the same gate — only the profile's rows went
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    },
  ]);
});
