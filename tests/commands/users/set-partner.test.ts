// Tests for commands/users/set-partner.ts — exact stdout/stderr/exit
// code via runMain.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/set-partner.ts';
import { readAccountRow } from '../../../core/accounts/accounts.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

// d1 is a direct account; msp1 exists
const ROWS = {
  accounts: [
    {
      contact: 'd1@example.com',
      id: 'd1',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: null,
    },
  ],
  partners: [{ contact: 'm1@example.com', id: 'msp1', name: 'MSP One' }],
};

void test('set-partner usage and errors', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: set-partner <account> <partner|direct>\n',
  );
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', 'msp1'], i2), 1);
  assert.equal(stderrText(e2), 'unknown account: ghost\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['d1', 'ghost'], i3), 1);
  assert.equal(stderrText(e3), 'unknown partner: ghost\n');
});

void test('set-partner assigns and unassigns', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['d1', 'msp1'], io), 0);
  assert.equal(stdoutText(out), 'account d1 partner: msp1\n');
  assert.equal(readAccountRow(ctx, 'd1')?.partnerId, 'msp1');

  const { err: e2, io: i2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['d1', 'direct'], i2), 0);
  assert.equal(stdoutText(o2), 'account d1 partner: direct\n');
  assert.equal(readAccountRow(ctx, 'd1')?.partnerId, null);
  assert.equal(stderrText(e2), '');
});
