// Tests for commands/users/rotate-doh-path.ts — exact stdout/stderr/exit
// code via runMain. The new path is node:crypto randomBytes now, so the
// row asserts the shape, not the value. 'profile not found' and 'config
// check failed' are stderr now (stdout in bash).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { main } from '../../../commands/users/rotate-doh-path.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  cpHandler,
  errText,
  fixtureCtx,
  installHandler,
  LIFE_USERS,
  makeIo,
  makeRunner,
  opensslSeq,
  outText,
} from '../../helpers.ts';

void test('rotate-doh-path swaps path and rebuilds profile', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  // only the kids row's path changed
  assert.match(usersLua, /path="\/dns-[0-9a-f]{16}"/);
  assert.ok(usersLua.includes('path="/dns-old1"')); // default untouched
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  const text = outText(out);
  assert.ok(text.includes('profile updated for kids\n'));
  assert.ok(
    text.includes(
      'DoH path rotated for a1x_liisa/kids. install the profile again.\n',
    ),
  );
  // not found → stderr now
  const { err: e2, io: i2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'nope'], i2), 1);
  assert.equal(errText(e2), 'profile not found: a1x_liisa/nope\n');
  assert.equal(outText(o2), '');
});

void test('rotate-doh-path post-commit failure keeps the rotation', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // the mobileconfig re-render fails after the store txn committed —
  // the new path stays (no .bak restore exists anymore)
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.match(usersLua, /profile="kids"[^\n]*path="\/dns-[0-9a-f]{16}"/);
  assert.ok(usersLua.includes('path="/dns-old1"')); // default untouched
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.ok(errText(err).includes('install'));
  assert.equal(outText(out), '');
});
