// Tests for commands/users/add-account.ts — exact stdout/stderr/exit
// code via runMain (core/commands split step 4; the text checks moved
// here from the deleted core command test).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/add-account.ts';
import { readAccountRow } from '../../../core/accounts/accounts.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('add-account usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: add-account <contact-email> [id] [partner]\n',
  );
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['notanemail'], i2), 1);
  assert.equal(stderrText(e2), 'contact must be an email address\n');
  // a control byte inside the contact is rejected too (C0 + DEL)
  const { err: e2b, io: i2b } = makeIo();
  assert.equal(await runMain(main, ctx, ['a\x1b@b.com'], i2b), 1);
  assert.equal(stderrText(e2b), 'contact must be an email address\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['c@e.com', 'A_B'], i3), 1);
  assert.equal(stderrText(e3), 'invalid id: use a-z and 0-9, 2-16 chars\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['c@e.com', 'a1x'], i4), 1);
  assert.equal(stderrText(e4), 'account already exists: a1x\n');
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x@example.com', 'zz9'], i5), 1);
  assert.equal(stderrText(e5), 'contact already has an account\n');
  // the partner argument: bad shape, then unknown id (the fixture has no partners)
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['x@example.com', 'zz8', 'A_B'], i6),
    1,
  );
  assert.equal(
    stderrText(e6),
    'invalid partner: use a-z and 0-9, 2-16 chars\n',
  );
  const { err: e7, io: i7 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['x@example.com', 'zz8', 'ghost'], i7),
    1,
  );
  assert.equal(stderrText(e7), 'unknown partner: ghost\n');
});

void test('add-account prints the created id', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['new@example.com', 's5t01'], io), 0);
  assert.equal(stdoutText(out), 'account created: s5t01\n');
  assert.equal(stderrText(err), '');
});

void test('add-account links a partner', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      partners: [{ contact: 'm@example.com', id: 'msp1', name: 'MSP One' }],
    },
  });
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['new@example.com', 's5t02', 'msp1'], io),
    0,
  );
  assert.equal(stdoutText(out), 'account created: s5t02\n');
  assert.equal(stderrText(err), '');
  assert.equal(readAccountRow(ctx, 's5t02')?.partnerId, 'msp1');
});
