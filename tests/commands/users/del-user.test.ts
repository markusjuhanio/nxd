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
  errText,
  fixtureCtx,
  installHandler,
  inText,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

void test('del-user confirm and full delete', async () => {
  const { ctx } = fixtureCtx({
    stats: {
      '20261113':
        'a1x_liisa/default 5\na1x_liisa/kids 3\na1x_matti/default 9\n',
    },
    usersLua: LIFE_USERS,
  });
  ctx.runner = lifeRunner().runner;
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
  const { err, io, out } = makeIo();
  // 'user not found' is stderr now (was stdout)
  assert.equal(await runMain(main, ctx, ['ghost'], io), 1);
  assert.equal(
    errText(err),
    'user not found: ghost (use the full id, e.g. nxd_public)\n',
  );
  assert.equal(outText(out), '');
  // the second profile's delete txn publish fails → 'stopped' after
  // the first profile was already deleted; the cause lands on stderr
  // before the 'stopped' line (stdout+stderr in bash, both stderr now)
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  let usersCdbInstalls = 0;
  ctx2.runner = makeRunner({
    // each profile delete publishes users.cdb once — the kids txn
    // install is the second one
    [bin.install]: (argv) =>
      argv.some((a) => a.endsWith('users.cdb')) && ++usersCdbInstalls === 2
        ? { code: 9 }
        : installHandler(argv),
  }).runner;
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y\n');
  assert.equal(await runMain(main, ctx2, ['liisa'], i2), 1);
  const t2 = outText(o2);
  assert.ok(t2.includes('deleted a1x_liisa/default.\n'));
  assert.ok(!t2.includes('user a1x_liisa deleted.'));
  const e2t = errText(e2);
  assert.ok(e2t.includes('exited with code 9'));
  assert.ok(e2t.includes('stopped: could not delete kids\n'));
  // the kids row went in the committed txn — the store delete stands
  // and users.lua was already rewritten before the cdb install died
  const u2 = readFileSync(ctx2.usersLua, 'utf8');
  assert.ok(!u2.includes('a1x_liisa'));
});
