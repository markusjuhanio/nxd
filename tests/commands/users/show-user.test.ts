// Tests for commands/users/show-user.ts — exact stdout/stderr/exit code
// via runMain. The text checks moved unchanged from the deleted
// tests/core/users/show-user.test.ts (the Pi-hole group column is gone
// since C2-1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-user.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('show-user', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'account: a1x (shared limit: 500 qps)',
      'user limit (per profile): 100 qps',
      '',
      'PROFILE',
      'default',
      'kids',
    ].join('\n') + '\n',
  );
});

void test('show-user errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: show-user <account> <user>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost'], io2), 1);
  assert.equal(stderrText(err2), 'user not found: a1x/ghost\n');
});
