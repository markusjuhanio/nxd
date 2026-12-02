// Tests for commands/users/set-quota.ts — exact stdout/stderr/exit
// code via runMain (core/commands split step 4; the text checks moved
// here from the deleted core command test).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/set-quota.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('set-quota usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: set-quota <account> <max-users> <max-profiles>\n',
  );
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', '5'], i2), 1);
  assert.equal(
    stderrText(e2),
    'usage: set-quota <account> <max-users> <max-profiles>\n',
  );
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['A1x', '5', '5'], i3), 1);
  assert.equal(stderrText(e3), 'invalid account ID: A1x\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'x', '5'], i4), 1);
  assert.equal(stderrText(e4), 'limits must be numbers\n');
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', '0', '5'], i5), 1);
  assert.equal(stderrText(e5), 'limits must be at least 1\n');
  const { err: e6, io: i6 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', '5', '5'], i6), 1);
  assert.equal(stderrText(e6), 'unknown account: ghost\n');
});

void test('set-quota prints the echo and enforces usage', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', '9', '30'], io), 0);
  assert.equal(stdoutText(out), 'quota for a1x: 9 users, 30 profiles\n');
  assert.equal(stderrText(err), '');
  // '08' is decimal 8 ≥ 1 → accepted, echoed verbatim
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['b2y', '08', '09'], i2), 0);
  assert.equal(stdoutText(o2), 'quota for b2y: 08 users, 09 profiles\n');
  // limits below current usage are refused
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', '1', '30'], i3), 1);
  assert.equal(stderrText(e3), 'account uses 2 users, limit too low\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', '9', '2'], i4), 1);
  assert.equal(stderrText(e4), 'account uses 3 profiles, limit too low\n');
});
