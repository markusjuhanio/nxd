// Tests for commands/users/add-partner.ts — exact stdout/stderr/exit
// code via runMain.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/add-partner.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('add-partner usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: add-partner <id> <name> <contact-email>\n',
  );
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad', 'N', 'n@e.com'], i2), 1);
  assert.equal(stderrText(e2), 'invalid id: use a-z and 0-9, 2-16 chars\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['direct', 'N', 'n@e.com'], i3), 1);
  assert.equal(stderrText(e3), '"direct" is reserved\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ok01', 'N', 'bad'], i4), 1);
  assert.equal(stderrText(e4), 'contact must be an email address\n');
});

void test('add-partner prints the created id', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['msp9', 'MSP Nine', 'msp9@example.com'], io),
    0,
  );
  assert.equal(stdoutText(out), 'partner created: msp9\n');
  assert.equal(stderrText(err), '');
});
