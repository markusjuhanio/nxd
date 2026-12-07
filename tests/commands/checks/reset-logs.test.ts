// Tests for commands/checks/reset-logs.ts — stamp + message verbatim.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { main } from '../../../commands/checks/reset-logs.ts';
import { formatLocalDateTime } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { FIXTURE_NOW, fixtureCtx, makeIo, stdoutText } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('reset-logs', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    `counters reset: ${formatLocalDateTime(NOW)}\n`,
  );
  assert.equal(
    readFileSync(ctx.checkReset, 'utf8'),
    `${Math.floor(NOW / 1000)}\n`,
  );
});
