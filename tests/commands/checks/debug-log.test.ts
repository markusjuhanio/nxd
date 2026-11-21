// Tests for commands/checks/debug-log.ts — header + tail through runMain;
// getDebugState's own contract is in tests/core/dnsdist/debug.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/debug-log.ts';
import { localHm } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('debug-log', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    rows: { debug: [{ epoch: String(exp), user: 'a1x_liisa' }] },
  });
  const { runner } = makeRunner({
    [bin.tail]: () => ({
      stdout: '12:00:01 q example.com OK\n12:00:02 q bad.com BLOCKED\n',
    }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    `debug log · a1x_liisa · until ${localHm(exp * 1000)} · ctrl+c to stop\n` +
      '12:00:01 q example.com OK\n' +
      '12:00:02 q bad.com BLOCKED\n',
  );
});

void test('debug-log errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: debug-log <user>\n');
  const { err: err2, io: io2 } = makeIo();
  // no debug expiry → not on (even though the user exists)
  assert.equal(await runMain(main, ctx, ['matti'], io2), 1);
  assert.equal(
    errText(err2),
    'debug is not on for a1x_matti (start: debug-user a1x_matti [minutes])\n',
  );
});
