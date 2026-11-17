// Tests for core/users/rotate-dot-name.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { rotateDotName } from '../../../core/users/rotate-dot-name.ts';
import {
  bin,
  cpHandler,
  fixtureCtx,
  LIFE_USERS,
  makeIo,
  makeRunner,
  opensslSeq,
  outText,
} from '../../helpers.ts';

void test('rotate-dot-name swaps sni without update-profile', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await rotateDotName(ctx, ['liisa', 'kids'], io), 0);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('sni="0123456789abcdef.example.com"'));
  assert.ok(usersLua.includes('sni="old1.example.com"'));
  // no update-profile → no install/smime/x509 calls, only rand + check
  assert.ok(!calls.some((c) => c.argv[0] === bin.install));
  assert.ok(!calls.some((c) => c.argv[1] === 'smime' || c.argv[1] === 'x509'));
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.equal(
    outText(out),
    'DoT name rotated for a1x_liisa/kids. show it with: show-profile a1x_liisa kids\n',
  );
});
