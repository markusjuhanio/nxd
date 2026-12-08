// Tests for commands/system/live.ts — arg validation through runMain;
// streamLiveEvents' stream behavior is covered by tests/core/system/events.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/live.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('live [seconds] usage errors', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = makeRunner({}).runner;
  for (const arg of ['abc', '4', '5x', '-5', '9'.repeat(400)]) {
    const { err, io } = makeIo();
    assert.equal(await runMain(main, ctx, [arg], io), 1, arg);
    assert.equal(stderrText(err), 'usage: live [seconds, min 5]\n', arg);
  }
});

void test('live [seconds] forwards the window to the header', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = makeRunner({}).runner;
  for (const [args, iv] of [
    [[], '30'],
    [['5'], '5'],
    [['30'], '30'],
  ] as const) {
    const { io, out } = makeIo();
    assert.equal(await runMain(main, ctx, [...args], io), 0);
    assert.match(stdoutText(out), new RegExp(`live: DoH per ${iv} s,`));
  }
});
