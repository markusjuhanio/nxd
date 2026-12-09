// Tests for commands/users/del-partner.ts — exact stdout/stderr/exit
// code via runMain.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-partner.ts';
import { getPartner } from '../../../core/partners/partners.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  fixtureCtx,
  inText,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// msp1 owns c1/c2; empty1 has no accounts
const ROWS = {
  accounts: [
    {
      contact: 'c1@example.com',
      id: 'c1',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
    {
      contact: 'c2@example.com',
      id: 'c2',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
  ],
  partners: [
    { contact: 'm1@example.com', id: 'msp1', name: 'MSP One' },
    { contact: 'e1@example.com', id: 'empty1', name: 'Empty' },
  ],
};

void test('del-partner refuses before the prompt', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: del-partner <partner>\n');
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad'], i2), 1);
  assert.equal(stderrText(e2), 'invalid partner: Bad\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], i3), 1);
  assert.equal(stderrText(e3), 'unknown partner: ghost\n');
  // msp1 still has accounts — the refusal lists them
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['msp1'], i4), 1);
  assert.equal(
    stderrText(e4),
    'partner msp1 still has accounts: c1 c2\n' +
      'reassign or delete them first with set-partner / del-account.\n',
  );
});

void test('del-partner confirm outcomes', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  // 'n' → cancelled, partner kept
  const { io: i1, out: o1 } = makeIo();
  i1.stdin = inText('n\n', true);
  assert.equal(await runMain(main, ctx, ['empty1'], i1), 1);
  assert.equal(stdoutText(o1), 'cancelled\n');
  assert.doesNotThrow(() => getPartner(ctx, 'empty1'));
  // EOF → silent exit 1
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.stdin = inText('y'); // partial line, no newline → EOF
  assert.equal(await runMain(main, ctx, ['empty1'], i2), 1);
  assert.equal(stdoutText(o2), '');
  assert.equal(stderrText(e2), '');
  assert.doesNotThrow(() => getPartner(ctx, 'empty1'));
});

void test('del-partner happy path', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n', true);
  assert.equal(await runMain(main, ctx, ['empty1'], io), 0);
  assert.ok(stderrText(err).includes('delete partner empty1? (y/n) '));
  assert.equal(stdoutText(out), 'partner empty1 deleted.\n');
  assert.throws(
    () => getPartner(ctx, 'empty1'),
    (e) => e instanceof NxdError && e.kind === 'not-found',
  );
  // the member partner survives
  assert.doesNotThrow(() => getPartner(ctx, 'msp1'));
});
