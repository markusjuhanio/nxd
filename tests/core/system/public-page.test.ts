// Tests for core/system/public-page.ts — setPublicPage on/off data +
// fs side effects; the command's exact output pins live in
// tests/commands/system/public-page.test.ts.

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
import { setPublicPage } from '../../../core/system/public-page.ts';
import { bin, fixtureCtx, installHandler, makeRunner } from '../../helpers.ts';

void test('setPublicPage on installs the page, off removes it', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.publicBuiltDir, { recursive: true });
  writeFileSync(join(ctx.publicBuiltDir, 'index.html'), '<html>built</html>\n');
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  // 'on' without a built page fails first
  const { ctx: ctx2 } = fixtureCtx();
  await assert.rejects(setPublicPage(ctx2, true), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(e.message, 'build the page first: build-public-page');
    return true;
  });
  const on = await setPublicPage(ctx, true);
  assert.deepEqual(on, { domain: 'example.com' });
  const live = ctx.publicIndex;
  assert.equal(readFileSync(live, 'utf8'), '<html>built</html>\n');
  assert.equal(statSync(live).mode & 0o777, 0o644);
  assert.equal(statSync(dirname(live)).mode & 0o777, 0o755);
  const off = await setPublicPage(ctx, false);
  assert.deepEqual(off, { domain: 'example.com' });
  assert.equal(existsSync(live), false);
});

void test('setPublicPage off rejects on a real rm failure', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  mkdirSync(ctx.publicIndex); // index.html a directory → rm fails
  await assert.rejects(setPublicPage(ctx, false), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(
      e.message,
      `rm: cannot remove '${ctx.publicIndex}': Is a directory`,
    );
    return true;
  });
});
