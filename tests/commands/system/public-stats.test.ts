// Tests for commands/system/public-stats.ts — the exact
// stdout/stderr/exit through runMain; the fs side effects live in
// tests/core/system/status-stats.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/public-stats.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('public-stats page off → silent, exit 0', async () => {
  const { ctx } = makeCtx({ stats: { '2026-11-14': '_all 1 1\n' } }, NOW);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  // D1 — the run is recorded under admin-audit/jobs/
  assert.match(
    readFileSync(join(ctx.adminAuditDir, 'jobs', 'public-stats'), 'utf8'),
    /^OK=\d+\n/m,
  );
});

void test('public-stats page on → silent, stats.json written, exit 0', async () => {
  const { ctx } = makeCtx({ stats: { '2026-11-14': '_all 50 10\n' } }, NOW);
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'x');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  const target = join(ctx.nxdPublicDir, 'stats.json');
  assert.equal(
    readFileSync(target, 'utf8'),
    '{"updated":"12:00","from":"2026-11-14","p":[' +
      '{"q":50,"b":10,"t":0},{"q":50,"b":10,"t":0},{"q":50,"b":10,"t":0},' +
      '{"q":50,"b":10,"t":0}]}\n',
  );
  assert.equal(statSync(target).mode & 0o777, 0o644);
});

void test('public-stats rm failure → diagnostic, exit 1', async () => {
  const { ctx } = makeCtx({}, NOW);
  const target = join(ctx.nxdPublicDir, 'stats.json');
  mkdirSync(target, { recursive: true }); // stats.json a directory → rm fails
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    `rm: cannot remove '${target}': Is a directory\n`,
  );
  assert.equal(stdoutText(out), '');
});
