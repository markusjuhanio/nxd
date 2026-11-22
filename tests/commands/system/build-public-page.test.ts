// Tests for commands/system/build-public-page.ts — the exact
// stdout/stderr/exit through runMain; the typed results and fs side
// effects live in tests/core/system/build-public-page.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/build-public-page.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  installHandler,
  makeIo,
  makeRunner,
  pubCtx,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('build-public-page unknown user → user not found, exit 1', async () => {
  const { ctx } = pubCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], io), 1);
  assert.equal(stderrText(err), 'user not found: ghost\n');
  assert.equal(stdoutText(out), '');
});

void test('build-public-page prints the publish hint, exit 0', async () => {
  const { ctx } = pubCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'built. publish with: public-page on\n');
  assert.equal(stderrText(err), '');
});

void test('build-public-page live update → live line, exit 0', async () => {
  const { ctx } = pubCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'old');
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    'built and updated the live page: https://example.com/\n',
  );
  assert.equal(stderrText(err), '');
});

void test('build-public-page install failure → child code, no success line', async () => {
  const { ctx } = pubCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'old');
  const { runner } = makeRunner({ [bin.install]: () => ({ code: 1 }) });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.match(stderrText(err), /exited with code 1\n$/);
  assert.equal(stdoutText(out), '');
});

void test('build-public-page missing template → cannot read, exit 1', async () => {
  const { ctx } = pubCtx();
  unlinkSync(ctx.publicPageTemplate);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), `cannot read ${ctx.publicPageTemplate}\n`);
  assert.equal(stdoutText(out), '');
});
