// Tests for commands/users/show-accounts.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved unchanged from the deleted
// tests/core/accounts/show-accounts.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-accounts.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  makeCtx,
  makeIo,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('show-accounts', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    outText(out),
    [
      'ACCOUNT   USERS  PROFILES  QPS',
      'a1x       2/5    3/20      500',
      '  a1x@example.com',
      'b2y       1/3    1/10      -',
      '  b2y@example.com',
    ].join('\n') + '\n',
  );
});

void test('show-accounts missing file', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua }, NOW);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(outText(out), 'no accounts\n');
});
