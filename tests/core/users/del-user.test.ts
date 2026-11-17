// Tests for core/users/del-user.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { delUser } from '../../../core/users/del-user.ts';
import {
  bin,
  cpHandler,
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

void test('del-user confirmPartial and full delete', async () => {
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
    [bin.install]: installHandler, // applyLimit's limits.lua rewrite is real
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
  const { io, out } = makeIo();
  // empty stdin → 'cancelled' PRINTED (no set -e — not the silent eof);
  // the 'profiles in' line precedes the prompt like bash :11
  io.in = inText('');
  assert.equal(await delUser(ctx, ['liisa'], io, piFake().fetchFn), 1);
  assert.equal(
    outText(out),
    'profiles in a1x_liisa: default kids\ncancelled\n',
  );
  // 'ye' garbage → cancelled too
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('ye\n');
  assert.equal(await delUser(ctx, ['liisa'], i2, piFake().fetchFn), 1);
  assert.equal(outText(o2), 'profiles in a1x_liisa: default kids\ncancelled\n');
  // bare 'y' WITHOUT newline → PROCEEDS (partial input evaluated)
  const { io: i3, out: o3 } = makeIo();
  i3.in = inText('y');
  assert.equal(await delUser(ctx, ['liisa'], i3, piFake().fetchFn), 0);
  const text = outText(o3);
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
  const { io, out } = makeIo();
  assert.equal(await delUser(ctx, ['ghost'], io, piFake().fetchFn), 1);
  assert.equal(
    outText(out),
    'user not found: ghost (use the full id, e.g. nxd_public)\n',
  );
  // second profile's Pi-hole delete fails → 'stopped' after the first
  // profile was already deleted (bash: no set -e, per-profile ||).
  // kids' ecs is not an IP → pihole-client 'bad ip' exit 1 (del-profile
  // propagates it; delClient's DELETE itself ignores failures like bash)
  const badEcs = LIFE_USERS.replace('ecs="10.200.1.2/32"', 'ecs="bad"');
  const { ctx: ctx2 } = fixtureCtx({ usersLua: badEcs });
  ctx2.runner = lifeRunner().runner;
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('y\n');
  assert.equal(await delUser(ctx2, ['liisa'], i2, piFake().fetchFn), 1);
  const t2 = outText(o2);
  assert.ok(t2.includes('deleted a1x_liisa/default.\n'));
  assert.ok(t2.includes('stopped: could not delete kids\n'));
  assert.ok(!t2.includes('user a1x_liisa deleted.'));
  // bash parity: del-profile's sed runs BEFORE pihole-client, so the kids
  // row is gone even though its deletion "failed" — the user is left
  // with zero profiles (the documented no-last-profile-guard gap)
  const u2 = readFileSync(ctx2.usersLua, 'utf8');
  assert.ok(!u2.includes('a1x_liisa'));
});
