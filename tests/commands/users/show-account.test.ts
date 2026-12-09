// Tests for commands/users/show-account.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved unchanged from the deleted
// tests/core/accounts/show-account.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-account.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('show-account', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'account: a1x',
      '  a1x@example.com',
      '  partner: direct',
      'users 2/5 · profiles 3/20 · shared limit: 500 qps',
      '',
      'liisa · per-profile limit: 100 qps',
      '  default',
      '  kids',
      '',
      'matti · per-profile limit: none',
      '  default',
    ].join('\n') + '\n',
  );
});

void test('show-account shows the partner', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      accounts: [
        {
          contact: 'a1x@example.com',
          id: 'a1x',
          maxProfiles: '20',
          maxUsers: '5',
          partnerId: 'msp1',
        },
        {
          contact: 'b2y@example.com',
          id: 'b2y',
          maxProfiles: '10',
          maxUsers: '3',
          partnerId: null,
        },
      ],
      partners: [{ contact: 'm@example.com', id: 'msp1', name: 'MSP One' }],
    },
  });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'account: a1x',
      '  a1x@example.com',
      '  partner: msp1',
      'users 2/5 · profiles 3/20 · shared limit: 500 qps',
      '',
      'liisa · per-profile limit: 100 qps',
      '  default',
      '  kids',
      '',
      'matti · per-profile limit: none',
      '  default',
    ].join('\n') + '\n',
  );
});

void test('show-account errors and empty account', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: show-account <account>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad'], io2), 1);
  assert.equal(stderrText(err2), 'invalid account ID: Bad\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['none'], io3), 1);
  assert.equal(stderrText(err3), 'unknown account: none\n');
});
