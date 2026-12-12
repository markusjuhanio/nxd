// Tests for commands/checks/check-details.ts — the report layout through
// runMain; getDetails' typed data is in tests/core/checks/details.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/check-details.ts';
import { main as fileCheckMain } from '../../../commands/system/file-check.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  awkHandler,
  findHandler,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stdoutText,
  xargsHandler,
} from '../../helpers.ts';

void test('check-details section layout on degraded input', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'd1',
          profile: 'default',
          sni: 's1.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'a1x_liisa',
        },
      ],
    },
  });
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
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
  // the row widths pinned byte-exact: Cert/Lists at width 4,
  // Memory/Top/Pressure at width 10
  assert.ok(text.includes('  Cert · '));
  assert.ok(text.includes('  Lists · '));
  assert.ok(text.includes('  Memory     · '));
  assert.ok(text.includes('  Top        · '));
  assert.ok(text.includes('  Pressure   · '));
});

// roadmap 2b C2-3 — the details `Lists` row shares check's
// lists-table text (empty table → `unknown … fetch 0/0`)
void test('check-details Lists row from the lists table', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.match(stdoutText(out), /^ {2}Lists · unknown · fetch 0\/0$/m);
});

// W20 — a failed `ss` probe shows `unknown` open-connections, not a fake 0
void test('check-details DOT unknown on ss failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  assert.match(stdoutText(out), /^DOT · 0 conns · unknown/m);
});

// the WEB `Status` row prints only when the caddy access log yields
// statuses — width 6, pinned byte-exact
void test('check-details Status row from the caddy access log', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  const nowSec = Math.floor(FIXTURE_NOW / 1000);
  writeFileSync(
    join(ctx.caddyLogDir, 'access.log'),
    `{"ts":${nowSec - 100},"status":200,"duration":0.01,"request":{"remote_ip":"203.0.113.9","uri":"/dns-abc123?dns=x"}}\n`,
  );
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.match(stdoutText(out), /^ {2}Status · 200×1$/m);
});

// R4 pinning — the UPKEEP backup text the restructure rewrites:
// none / fresh multi-copy / count-and-free fallbacks
void test('check-details UPKEEP backup text variants', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  const nowSec = Math.floor(FIXTURE_NOW / 1000);
  // no backup.status → 'backup none'
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  assert.match(stdoutText(none.out), /^UPKEEP · backup none$/m);
  // a fresh multi-copy with free space
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 2 * 3600}\nCOUNT=3\nFREE=9G\n`,
  );
  const fresh = makeIo();
  await runMain(main, ctx, [], fresh.io);
  assert.match(
    stdoutText(fresh.out),
    /^UPKEEP · backup 2h ago · 3 copies · 9G free$/m,
  );
  // missing COUNT/FREE → the 0-copies and ?-free fallbacks
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 5 * 3600}\n`,
  );
  const bare = makeIo();
  await runMain(main, ctx, [], bare.io);
  assert.match(
    stdoutText(bare.out),
    /^UPKEEP · backup 5h ago · 0 copies · \? free$/m,
  );
});

void test('check-details SECURITY files non-OK truncates >35-char paths and caps at 3', async () => {
  const { ctx } = fixtureCtx();
  const fc = ctx.fileCheckPaths[0];
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.awk]: awkHandler,
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.find]: findHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.xargs]: xargsHandler,
  });
  ctx.dependencies.runner = runner;
  await runMain(fileCheckMain, ctx, ['accept'], makeIo().io);
  mkdirSync(join(fc, 'very/long/nested/directory/structure/for/testing'), {
    recursive: true,
  });
  writeFileSync(join(fc, 'a.txt'), '1');
  writeFileSync(join(fc, 'b.txt'), '2');
  writeFileSync(join(fc, 'c.txt'), '3');
  writeFileSync(
    join(fc, 'very/long/nested/directory/structure/for/testing/d.txt'),
    '4',
  );
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.match(text, /^SECURITY · .* · files 4 changed$/m);
  assert.match(text, /^ {2}added {3}· \.\..{35}$/m);
  assert.match(text, /^ {2}\+ 1 more$/m);
});
