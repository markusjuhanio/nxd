// Tests for commands/system/live.ts — the arg check pins usage to stdout
// (bash echo parity) with exit 1; valid args start streams and are covered
// by tests/core/system/live.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/live.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('live arg validation prints usage to stdout, exit 1', async () => {
  const { ctx } = fixtureCtx();
  for (const args of [['3'], ['abc'], ['x']]) {
    const { err, io, out } = makeIo();
    assert.equal(await runMain(main, ctx, args, io), 1);
    assert.equal(outText(out), 'usage: live [seconds, min 5]\n');
    assert.equal(err.length, 0);
  }
});
