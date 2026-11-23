// Tests for commands/system/commands.ts — stdout = LIST, exit 0
// through runMain.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/commands.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { LIST } from '../../../core/system/command-list.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('commands prints LIST, exit 0', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), LIST);
  assert.equal(stderrText(err), '');
});
