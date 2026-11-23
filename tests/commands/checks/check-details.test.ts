// Tests for commands/checks/check-details.ts — the report layout through
// runMain; getDetails' typed data is in tests/core/checks/details.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/check-details.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  fixtureCtx,
  makeIo,
  makeRunner,
  stdoutText,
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
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.match(text, /^== \S+ \d{2}:\d{2} · /);
  for (const section of [
    'DOT ·',
    'DNS · today',
    'VPN ·',
    'WEB ·',
    'SECURITY ·',
    'UPKEEP ·',
    'MACHINE',
  ]) {
    assert.ok(text.includes(section), `missing ${section}`);
  }
});

// roadmap 2b C2-3 — the details `Lists` row shares check's
// lists-table text (empty table → `unknown … fetch 0/0`)
void test('check-details Lists row from the lists table', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.match(stdoutText(out), /^ +Lists · unknown · fetch 0\/0$/m);
});

// W20 — a failed `ss` probe shows `unknown` open-connections, not a fake 0
void test('check-details DOT unknown on ss failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  assert.match(stdoutText(out), /^DOT · 0 conns · unknown/m);
});
