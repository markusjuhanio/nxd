// Tests for core/checks/reset-logs.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13c).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { resetLogs } from '../../../core/checks/reset-logs.ts';
import { localYmdHms } from '../../../core/pure/format.ts';
import { FIXTURE_NOW, fixtureCtx, makeIo, outText } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

// ---------- reset-logs.sh ----------

void test('reset-logs', () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(resetLogs(ctx, [], io), 0);
  assert.equal(outText(out), `counters reset: ${localYmdHms(NOW)}\n`);
  assert.equal(
    readFileSync(ctx.checkReset, 'utf8'),
    `${Math.floor(NOW / 1000)}\n`,
  );
});
