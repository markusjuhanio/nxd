// Tests for core/dnsdist/debug.ts — setDebugMode's store write + bundle
// republish and getDebugState's debug_expiries store read. C2-2 deleted
// debug.lua and its render — the store is the only data source.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getDebugState, setDebugMode } from '../../../core/dnsdist/debug.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore } from '../../../core/store/db.ts';
import { loadStoreRows } from '../../../core/store/entities.ts';
import {
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeRunner,
  nonBundleInstalls,
  programPaths,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const storeDebug = (ctx: {
  dataDb: string;
}): { acct: string; epoch: string; user: string }[] => {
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

void test('setDebugMode on → store row + audit', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      debug: [
        { acct: 'a1x', epoch: '1893456000', user: 'liisa' },
        { acct: 'b2y', epoch: '1', user: 'anna' },
      ],
    },
  });
  const { calls, runner } = makeRunner({
    [programPaths.install]: installHandler,
  });
  ctx.dependencies.runner = runner;
  const r = await setDebugMode(ctx, 'a1x', 'liisa', '10');
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(r, { expiresAt: exp, user: 'a1x/liisa' });
  // liisa's expiry replaced, anna's expired row dropped — committed rows
  assert.deepEqual(storeDebug(ctx), [
    { acct: 'a1x', epoch: String(exp), user: 'liisa' },
  ]);
  // one audit line for the write
  assert.match(auditLog(ctx), / debug-user a1x\/liisa 10\n$/);
  // the only installs are the bundle publish's own steps under bundleDir
  assert.equal(nonBundleInstalls(calls, ctx).length, 0);
});

void test('setDebugMode off → rows gone + RAM log removed', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx, dir } = fixtureCtx({
    rows: { debug: [{ acct: 'a1x', epoch: String(exp), user: 'liisa' }] },
  });
  const { runner } = makeRunner({ [programPaths.install]: installHandler });
  ctx.dependencies.runner = runner;
  const log = join(dir, 'debug', 'a1x-liisa.log');
  writeFileSync(log, 'query log\n');
  const r = await setDebugMode(ctx, 'a1x', 'liisa', 'off');
  assert.deepEqual(r, { expiresAt: null, user: 'a1x/liisa' });
  assert.deepEqual(storeDebug(ctx), []);
  assert.equal(existsSync(log), false);
  assert.match(auditLog(ctx), / debug-user a1x\/liisa off\n$/);
});

void test('setDebugMode publish failure: error surfaces, audit+DB committed', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    () => setDebugMode(ctx, 'a1x', 'liisa', '10'),
    /exited with code 1/,
  );
  // commit → audit → publish order: the publish failed but the row and
  // the audit line already landed (the documented drift window)
  const exp = Math.floor(NOW / 1000) + 600;
  assert.deepEqual(storeDebug(ctx), [
    { acct: 'a1x', epoch: String(exp), user: 'liisa' },
  ]);
  assert.match(auditLog(ctx), / debug-user a1x\/liisa 10\n$/);
});

void test('setDebugMode validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [programPaths.install]: installHandler });
  ctx.dependencies.runner = runner;
  await assert.rejects(setDebugMode(ctx, 'a1x', 'ghost', '5'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.message, 'user not found: a1x/ghost');
    return true;
  });
  await assert.rejects(
    setDebugMode(ctx, 'a1x', 'liisa', '61'),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.message, 'minutes must be 1-60, or off');
      return true;
    },
  );
  // '010' decimal: 10 minutes (Q3 — no more octal)
  const r = await setDebugMode(ctx, 'a1x', 'liisa', '010');
  assert.equal(r.expiresAt, Math.floor(NOW / 1000) + 600);
  // the failed calls wrote nothing: the only audit line is the success
  assert.equal(auditLog(ctx).trimEnd().split('\n').length, 1);
  assert.match(auditLog(ctx), / debug-user a1x\/liisa 010\n$/);
});

void test('getDebugState → expiry + logPath; off → not-found', () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx, dir } = fixtureCtx({
    rows: { debug: [{ acct: 'a1x', epoch: String(exp), user: 'liisa' }] },
  });
  const st = getDebugState(ctx, 'a1x', 'liisa');
  assert.deepEqual(st, {
    expiresAt: exp,
    logPath: join(dir, 'debug', 'a1x-liisa.log'),
    user: 'a1x/liisa',
  });
  // a user without a live expiry reads as off
  assert.throws(
    () => getDebugState(ctx, 'a1x', 'matti'),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.match(e.message, /debug is not on for a1x\/matti/);
      return true;
    },
  );
});
