// Tests for commands/users/show-accounts.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved unchanged from the deleted
// tests/core/accounts/show-accounts.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-accounts.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeCtx, makeIo, stdoutText } from '../../helpers.ts';

void test('show-accounts', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    [
      'ACCOUNT   USERS  PROFILES  QPS',
      'a1x       2/5    3/20      500',
      '  a1x@example.com',
      'b2y       1/3    1/10      -',
      '  b2y@example.com',
    ].join('\n') + '\n',
  );
});

void test('show-accounts marks the partner', async () => {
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
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    [
      'ACCOUNT   USERS  PROFILES  QPS',
      'a1x       2/5    3/20      500',
      '  a1x@example.com · partner msp1',
      'b2y       1/3    1/10      -',
      '  b2y@example.com',
    ].join('\n') + '\n',
  );
});

void test('show-accounts missing file', async () => {
  const { ctx } = makeCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'no accounts\n');
});
