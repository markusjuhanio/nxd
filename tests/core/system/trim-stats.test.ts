// Tests for commands/system/trim-stats.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main as trimStatsMain } from '../../../commands/system/trim-stats.ts';
import { FIXTURE_NOW, makeCtx } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('trim-stats', async () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-08-15': 'x/y 1 1\n_all 2 0\n', // older than 90d → trimmed
        '2026-11-14': 'x/y 1 1\n', // recent → untouched
      },
    },
    NOW,
  );
  mkdirSync(ctx.threatsDir, { recursive: true });
  writeFileSync(join(ctx.threatsDir, '2026-08-15.log'), 'x\n'); // old → deleted
  writeFileSync(join(ctx.threatsDir, '2026-11-14.log'), 'x\n'); // recent → kept
  assert.equal(await trimStatsMain(ctx), 0);
  // D1 — the run is recorded under admin-audit/jobs/
  assert.match(
    readFileSync(join(ctx.adminAuditDir, 'jobs', 'trim-stats'), 'utf8'),
    /^OK=\d+\n/m,
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-08-15.stats'), 'utf8'),
    '_all 2 0\n',
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-14.stats'), 'utf8'),
    'x/y 1 1\n',
  );
  assert.throws(() => readFileSync(join(ctx.threatsDir, '2026-08-15.log')));
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-14.log'), 'utf8'),
    'x\n',
  );
});
