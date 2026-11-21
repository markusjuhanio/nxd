// Tests for commands/checks/check-details.ts — the report layout through
// runMain; getDetails' typed data is in tests/core/checks/details.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/check-details.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

void test('check-details section layout on degraded input', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'd1',
          path: '/dns-0123456789abcdef',
          profile: 'default',
          sni: 's1.example.com',
          statsOff: false,
          user: 'a1x_liisa',
        },
      ],
    },
  });
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.match(text, /^== \S+ \d{2}:\d{2} · /);
  for (const section of [
    'DOH ·',
    'DOT ·',
    'DNS · today',
    'VPN ·',
    'OTHER ·',
    'SECURITY ·',
    'UPKEEP ·',
    'MACHINE',
  ]) {
    assert.ok(text.includes(section), `missing ${section}`);
  }
});

// decision 2026-11-17 option b: TELEPORTER=missing appends
// ' · teleporter missing' on both halves of the UPKEEP header row.
void test('check-details teleporter-missing upkeep row', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const nowSec = Math.floor(FIXTURE_NOW / 1000);
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 3600}\nCOUNT=1\nFREE=9G\nTELEPORTER=missing\n`,
  );
  writeFileSync(
    join(ctx.adminAuditDir, 'manual-backup.status'),
    `TS=${nowSec - 86400}\nTELEPORTER=missing\n`,
  );
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  assert.match(
    outText(out),
    /^UPKEEP · backup \d+h ago · 1 copy · 9G free · teleporter missing · manual \d+d ago · teleporter missing$/m,
  );
});

// roadmap 2b A3 — the details `Lists` row carries the same fetch
// suffix as check's (the seeded fixture store's empty table →
// `fetch 0/0`)
void test('check-details Lists row fetch suffix', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(FIXTURE_NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.match(
    outText(out),
    /^ +Lists · \d+h ago · 1\.5M domains · fetch 0\/0$/m,
  );
});
