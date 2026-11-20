// Tests for core/dnsdist/debug.ts — setDebug's store write + scoped
// debug.lua publish and getDebugState's debug_expiries store read.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getDebugState, setDebug } from '../../../core/dnsdist/debug.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { loadStoreRows, openStore } from '../../../core/store/db.ts';
import {
  bin,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeCtx,
  makeRunner,
  nonBundleInstalls,
  seedStore,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const storeDebug = (ctx: {
  dataDb: string;
}): { epoch: string; user: string }[] => {
  const db = openStore(ctx.dataDb);
  try {
    return loadStoreRows(db).debug;
  } finally {
    db.close();
  }
};

const auditLog = (ctx: { adminAuditDir: string }): string => {
  try {
    return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  } catch {
    return '';
  }
};

void test('setDebug on → store row + published debug.lua + audit', async () => {
  const { ctx } = fixtureCtx({
    debugLua:
      'return {\n  ["a1x_liisa"] = 1893456000,\n  ["b2y_anna"] = 1,\n}\n',
  });
  const { calls, runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const r = await setDebug(ctx, 'liisa', '10');
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(r, { expiresAt: exp, user: 'a1x_liisa' });
  // liisa's expiry replaced, anna's expired row dropped — committed rows
  assert.deepEqual(storeDebug(ctx), [
    { epoch: String(exp), user: 'a1x_liisa' },
  ]);
  // debug.lua is the canonical render of the committed rows
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
  // one audit line for the write
  assert.match(auditLog(ctx), / debug-user a1x_liisa 10\n$/);
  // the file existed → atomicRewrite; the only installs are the
  // bundle publish's own steps under bundleDir
  assert.equal(nonBundleInstalls(calls, ctx).length, 0);
});

void test('setDebug off → rows gone + RAM log removed', async () => {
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
  assert.deepEqual(storeDebug(ctx), []);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), 'return {\n}\n');
  assert.equal(existsSync(log), false);
  assert.match(auditLog(ctx), / debug-user a1x_liisa off\n$/);
});

void test('setDebug creates a missing debug.lua via install 640 root:_dnsdist', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua }, FIXTURE_NOW);
  seedStore(ctx); // no debugLua file → the publish create path (installAs)
  const { calls, runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const r = await setDebug(ctx, 'liisa', '10');
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(r, { expiresAt: exp, user: 'a1x_liisa' });
  const installs = nonBundleInstalls(calls, ctx);
  assert.equal(installs.length, 1);
  assert.deepEqual(installs[0].argv.slice(1, 7), [
    '-m',
    '640',
    '-o',
    'root',
    '-g',
    '_dnsdist',
  ]);
  assert.equal(installs[0].argv.at(-1), ctx.debugLua);
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
});

void test('setDebug publish failure: error surfaces, audit+DB committed', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua }, FIXTURE_NOW);
  seedStore(ctx); // no debugLua file → install path
  const { runner } = makeRunner({ [bin.install]: () => ({ code: 1 }) });
  ctx.runner = runner;
  await assert.rejects(
    () => setDebug(ctx, 'liisa', '10'),
    /exited with code 1/,
  );
  assert.equal(existsSync(ctx.debugLua), false);
  // commit → audit → publish order: the publish failed but the row and
  // the audit line already landed (the documented drift window)
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(storeDebug(ctx), [
    { epoch: String(exp), user: 'a1x_liisa' },
  ]);
  assert.match(auditLog(ctx), / debug-user a1x_liisa 10\n$/);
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
  // the failed calls wrote nothing: the only audit line is the success
  assert.equal(auditLog(ctx).trimEnd().split('\n').length, 1);
  assert.match(auditLog(ctx), / debug-user a1x_liisa 010\n$/);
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
