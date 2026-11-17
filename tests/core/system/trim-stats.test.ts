// Tests for dns/scripts/system/trim-stats.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main as trimStatsMain } from '../../../dns/scripts/system/trim-stats.ts';
import { FIXTURE_NOW, makeCtx } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('trim-stats', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-08-15': 'x/y 1 1\n_all 2 0\n', // older than 90d → trimmed
        '2026-11-14': 'x/y 1 1\n', // recent → untouched
      },
    },
    NOW,
  );
  assert.equal(trimStatsMain(ctx), 0);
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-08-15.stats'), 'utf8'),
    '_all 2 0\n',
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-14.stats'), 'utf8'),
    'x/y 1 1\n',
  );
});
