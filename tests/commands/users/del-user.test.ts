// Tests for commands/users/del-user.ts — exact stdout/stderr/exit code
// via runMain. `confirm` (not confirmPartial) per the split decision:
// EOF without a newline exits silently — empty stdin and a bare 'y'
// alike. 'user not found' and 'stopped' are stderr now (stdout in bash).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-user.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  cpHandler,
  errText,
  fixtureCtx,
  installHandler,
  inText,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  opensslSeq,
  outText,
  piFake,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('del-user confirm and full delete', async () => {
  const { ctx } = fixtureCtx({
    stats: {
      '20261113':
        'a1x_liisa/default 5\na1x_liisa/kids 3\na1x_matti/default 9\n',
    },
    usersLua: LIFE_USERS,
  });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('changes()')) {
        return { stdout: '0\n' };
      }
      if (sql.includes('select count')) {
        return { stdout: '0\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  ctx.piFetch = piFake().fetchFn;
  const { io, out } = makeIo();
  // empty stdin → eof → SILENT exit 1 (no 'cancelled'); the 'profiles
  // in' line precedes the prompt like bash :11
  io.in = inText('');
  assert.equal(await runMain(main, ctx, ['liisa'], io), 1);
  assert.equal(outText(out), 'profiles in a1x_liisa: default kids\n');
  // 'ye' garbage → cancelled
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('ye\n');
  assert.equal(await runMain(main, ctx, ['liisa'], i2), 1);
  assert.equal(outText(o2), 'profiles in a1x_liisa: default kids\ncancelled\n');
  // bare 'y' WITHOUT newline → eof → does NOT proceed (aligned with the
  // other deletes; users.lua untouched)
  const { io: i3, out: o3 } = makeIo();
  i3.in = inText('y');
  assert.equal(await runMain(main, ctx, ['liisa'], i3), 1);
  assert.equal(outText(o3), 'profiles in a1x_liisa: default kids\n');
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), LIFE_USERS);
  // 'y\n' → full delete
  const { io: i4, out: o4 } = makeIo();
  i4.in = inText('y\n');
  assert.equal(await runMain(main, ctx, ['liisa'], i4), 0);
  const text = outText(o4);
  assert.ok(text.startsWith('profiles in a1x_liisa: default kids\n'));
  assert.ok(text.includes('deleted a1x_liisa/default.\n'));
  assert.ok(text.includes('deleted a1x_liisa/kids.\n'));
  assert.ok(text.includes('user a1x_liisa deleted.\n'));
  // users.lua keeps only matti's row; limits key removed
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(!usersLua.includes('a1x_liisa'));
  assert.ok(usersLua.includes('a1x_matti'));
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa'));
});

void test('del-user not found and mid-loop stop', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  ctx.piFetch = piFake().fetchFn;
  const { err, io, out } = makeIo();
  // 'user not found' is stderr now (was stdout)
  assert.equal(await runMain(main, ctx, ['ghost'], io), 1);
  assert.equal(
    errText(err),
    'user not found: ghost (use the full id, e.g. nxd_public)\n',
  );
  assert.equal(outText(out), '');
  // second profile's Pi-hole delete fails → 'stopped' after the first
  // profile was already deleted; the cause lands on stderr before the
  // 'stopped' line (both stdout/stderr respectively in bash are stderr now)
  const badEcs = LIFE_USERS.replace('ecs="10.200.1.2/32"', 'ecs="bad"');
  const { ctx: ctx2 } = fixtureCtx({ usersLua: badEcs });
  ctx2.runner = lifeRunner().runner;
  ctx2.piFetch = piFake().fetchFn;
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y\n');
  assert.equal(await runMain(main, ctx2, ['liisa'], i2), 1);
  const t2 = outText(o2);
  assert.ok(t2.includes('deleted a1x_liisa/default.\n'));
  assert.ok(!t2.includes('user a1x_liisa deleted.'));
  const e2t = errText(e2);
  assert.ok(e2t.includes('bad ip\n'));
  assert.ok(e2t.includes('stopped: could not delete kids\n'));
  // bash parity: del-profile's sed runs BEFORE pihole-client, so the kids
  // row is gone even though its deletion "failed" — the user is left
  // with zero profiles (the documented no-last-profile-guard gap)
  const u2 = readFileSync(ctx2.usersLua, 'utf8');
  assert.ok(!u2.includes('a1x_liisa'));
});
