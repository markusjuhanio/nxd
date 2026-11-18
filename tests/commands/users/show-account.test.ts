// Tests for commands/users/show-account.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved unchanged from the deleted
// tests/core/accounts/show-account.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-account.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('show-account', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'account: a1x',
      '  a1x@example.com',
      'users 2/5 · profiles 3/20 · shared limit: 500 qps',
      '',
      'a1x_liisa · per-profile limit: 100 qps',
      '  default   10.200.1.1/32',
      '  kids      10.200.1.2/32',
      '',
      'a1x_matti · per-profile limit: none',
      '  default   10.200.2.1/32',
    ].join('\n') + '\n',
  );
});

void test('show-account errors and empty account', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-account <account>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad'], io2), 1);
  assert.equal(errText(err2), 'account must be a-z0-9\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['none'], io3), 1);
  assert.equal(errText(err3), 'unknown account: none\n');
});
