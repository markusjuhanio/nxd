// Tests for core/users/rotate-doh-path.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { rotateDohPath } from '../../../core/users/rotate-doh-path.ts';
import {
  bin,
  cpHandler,
  errText,
  fixtureCtx,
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
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  // only the kids row's path changed; the / prefix comes from bash's
  // s#path="/$OLD"#path="/$NEW"# → path="/dns-<hex>"
  assert.ok(usersLua.includes('path="/dns-0123456789abcdef"'));
  assert.ok(usersLua.includes('path="/dns-old1"')); // default untouched
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  const text = outText(out);
  assert.ok(text.includes('profile updated for kids\n'));
  assert.ok(
    text.includes(
      'DoH path rotated for a1x_liisa/kids. install the profile again.\n',
    ),
  );
  // not found cases
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'nope'], i2), 1);
  assert.equal(outText(o2), 'profile not found: a1x_liisa/nope\n');
});

void test('rotate-doh-path check-config failure restores', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({ code: 1 }),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), LIFE_USERS);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), true);
  assert.equal(outText(out), 'config check failed, old file restored\n');
});
