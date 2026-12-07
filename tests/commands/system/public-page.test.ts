// Tests for commands/system/public-page.ts — the exact
// stdout/stderr/exit through runMain; the typed results and fs side
// effects live in tests/core/system/status-page.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/public-page.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  installHandler,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('public-page bogus arg → usage, exit 1', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], io), 1);
  assert.equal(stderrText(err), 'usage: public-page on|off\n');
  assert.equal(stdoutText(out), '');
});

void test('public-page on without a built page → build first, exit 1', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['on'], io), 1);
  assert.equal(stderrText(err), 'build the page first: build-public-page\n');
  assert.equal(stdoutText(out), '');
});

void test('public-page on → public page on line, exit 0', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.publicBuiltDir, { recursive: true });
  writeFileSync(join(ctx.publicBuiltDir, 'index.html'), '<html>built</html>\n');
  const { runner } = makeRunner({ [programPaths.install]: installHandler });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['on'], io), 0);
  assert.equal(stdoutText(out), 'public page on: https://example.org/\n');
  assert.equal(stderrText(err), '');
});

void test('public-page off → public page off line, exit 0', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'x');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['off'], io), 0);
  assert.equal(
    stdoutText(out),
    'public page off: https://example.org/ now aborts\n',
  );
  assert.equal(stderrText(err), '');
});

void test('public-page off rm failure → diagnostic, exit 1', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  mkdirSync(ctx.publicIndex); // index.html a directory → rm fails
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['off'], io), 1);
  assert.equal(
    stderrText(err),
    `rm: cannot remove '${ctx.publicIndex}': Is a directory\n`,
  );
  assert.equal(stdoutText(out), '');
});
