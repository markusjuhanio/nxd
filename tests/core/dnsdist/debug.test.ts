// Tests for core/dnsdist/debug.ts — setDebug/getDebugState: the
// debug.lua lifecycle and the typed results the commands render.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getDebugState, setDebug } from '../../../core/dnsdist/debug.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  bin,
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('setDebug on → expiresAt + debug.lua rewrite', async () => {
  const { ctx } = fixtureCtx({
    debugLua:
      'return {\n  ["a1x_liisa"] = 1893456000,\n  ["b2y_anna"] = 1,\n}\n',
  });
  const { calls, runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const r = await setDebug(ctx, 'liisa', '10');
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(r, { expiresAt: exp, user: 'a1x_liisa' });
  // anna's expired entry dropped, liisa's replaced at the end
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
  // the write goes through install -m 640 -o root -g _dnsdist
  const inst = calls.find((c) => c.argv[0] === bin.install);
  assert.deepEqual(inst?.argv.slice(1, 7), [
    '-m',
    '640',
    '-o',
    'root',
    '-g',
    '_dnsdist',
  ]);
});

void test('setDebug off → null expiry + RAM log removed', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx, dir } = fixtureCtx({
    debugLua: `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  });
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const log = join(dir, 'debug', 'a1x_liisa.log');
  writeFileSync(log, 'query log\n');
  const r = await setDebug(ctx, 'liisa', 'off');
  assert.deepEqual(r, { expiresAt: null, user: 'a1x_liisa' });
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), 'return {\n}\n');
  assert.equal(existsSync(log), false);
});

void test('setDebug validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  await assert.rejects(setDebug(ctx, 'ghost', '5'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.message, 'user not found: ghost');
    return true;
  });
  await assert.rejects(setDebug(ctx, 'liisa', '61'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.message, 'minutes must be 1-60, or off');
    return true;
  });
  // '010' decimal: 10 minutes (Q3 — no more octal)
  const r = await setDebug(ctx, 'liisa', '010');
  assert.equal(r.expiresAt, Math.floor(NOW / 1000) + 600);
});

void test('getDebugState → expiry + logPath; off → not-found', () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx, dir } = fixtureCtx({
    debugLua: `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  });
  const st = getDebugState(ctx, 'liisa');
  assert.deepEqual(st, {
    expiresAt: exp,
    logPath: join(dir, 'debug', 'a1x_liisa.log'),
    user: 'a1x_liisa',
  });
  // unknown user resolves like the bash (not-found error text)
  assert.throws(
    () => getDebugState(ctx, 'matti'),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.match(e.message, /debug is not on for a1x_matti/);
      return true;
    },
  );
});
