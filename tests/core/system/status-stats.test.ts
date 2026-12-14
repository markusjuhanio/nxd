// Tests for core/system/status-stats.ts — void return + fs side
// effects; the command's exact output pins live in
// tests/commands/system/public-stats.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import { writePublicStats } from '../../../core/system/status-stats.ts';
import { FIXTURE_NOW, makeCtx } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('writePublicStats page off removes stats.json', () => {
  const { ctx } = makeCtx({ stats: { '2026-11-14': '_all 1 1\n' } }, NOW);
  mkdirSync(ctx.nxdPublicDir, { recursive: true });
  writeFileSync(join(ctx.nxdPublicDir, 'stats.json'), 'old');
  writePublicStats(ctx);
  assert.equal(existsSync(join(ctx.nxdPublicDir, 'stats.json')), false);
});

void test('writePublicStats page on writes the totals JSON', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-13': '_all 100 5 2\n',
        '2026-11-14': 'a/b 7 1 1\n_all 50 10 3\n',
      },
    },
    NOW,
  );
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'x');
  writePublicStats(ctx);
  const target = join(ctx.nxdPublicDir, 'stats.json');
  // {"updated":"HH:MM","from":"FIRST","p":[…]}\n
  assert.equal(
    readFileSync(target, 'utf8'),
    '{"updated":"12:00","from":"2026-11-13","p":[' +
      '{"q":50,"b":10,"t":3},{"q":150,"b":15,"t":5},{"q":150,"b":15,"t":5},' +
      '{"q":150,"b":15,"t":5}]}\n',
  );
  assert.equal(statSync(target).mode & 0o777, 0o644);
  assert.equal(statSync(ctx.nxdPublicDir).mode & 0o777, 0o755);
});

void test('writePublicStats prints full counts above six digits', () => {
  const { ctx } = makeCtx(
    { stats: { '2026-11-14': '_all 1234567 42\n' } },
    NOW,
  );
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'x');
  writePublicStats(ctx);
  const target = join(ctx.nxdPublicDir, 'stats.json');
  // roadmap 4a #9 — String(n), not awk %.6g: 1234567 keeps every digit
  assert.equal(
    readFileSync(target, 'utf8'),
    '{"updated":"12:00","from":"2026-11-14","p":[' +
      '{"q":1234567,"b":42,"t":0},{"q":1234567,"b":42,"t":0},' +
      '{"q":1234567,"b":42,"t":0},{"q":1234567,"b":42,"t":0}]}\n',
  );
});

void test('writePublicStats page off rejects on a real rm failure', () => {
  const { ctx } = makeCtx({}, NOW);
  const target = join(ctx.nxdPublicDir, 'stats.json');
  mkdirSync(target, { recursive: true }); // stats.json a directory → rm fails
  assert.throws(
    () => {
      writePublicStats(ctx);
    },
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'failed');
      assert.equal(e.message, `rm: cannot remove '${target}': Is a directory`);
      return true;
    },
  );
});
