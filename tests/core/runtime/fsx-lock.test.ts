// Tests for the pid-file lock in core/runtime/fsx.ts (4e S2):
// acquire/release round-trip, a live holder's busy wait, dead-pid and
// stale-file reclaim, and the foreign-pid release guard.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import { acquireFileLock, withFileLock } from '../../../core/runtime/fsx.ts';
import { deadPid, makeCtx } from '../../helpers.ts';

// a live-pid waiter must give up fast; the injected sleep records each
// wait instead of waiting
const OPTS = { busy: 'busy for test', waitMs: 50 };

void test('acquire writes our pid; release unlinks it', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  const release = await acquireFileLock(ctx, lock, OPTS);
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid}`);
  release();
  assert.equal(existsSync(lock), false);
});

void test('a live holder makes the waiter busy', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  writeFileSync(lock, `${process.pid}\n`); // a live pid — this process
  const naps: number[] = [];
  ctx.dependencies.sleep = (ms) => {
    naps.push(ms);
    return Promise.resolve();
  };
  await assert.rejects(acquireFileLock(ctx, lock, OPTS), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.message, 'busy for test');
    return true;
  });
  assert.ok(naps.length > 0);
  // the foreign lock is left alone
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid}\n`);
});

void test('a dead pid is reclaimed and the lock taken', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  writeFileSync(lock, `${deadPid()}\n`);
  const release = await acquireFileLock(ctx, lock, OPTS);
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid}`);
  release();
});

void test('a pid-less file stale enough is reclaimed', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  writeFileSync(lock, '');
  utimesSync(lock, new Date(0), new Date(0));
  const release = await acquireFileLock(ctx, lock, OPTS);
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid}`);
  release();
});

void test('release leaves a foreign-pid file alone', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  const release = await acquireFileLock(ctx, lock, OPTS);
  // our file was reclaimed under us — the new holder's pid stays
  writeFileSync(lock, '99999\n');
  release();
  assert.equal(readFileSync(lock, 'utf8'), '99999\n');
});

void test('withFileLock returns the value and releases on throw', async () => {
  const { ctx, dir } = makeCtx({});
  const lock = join(dir, 'x.lock');
  const got = await withFileLock(ctx, lock, OPTS, () => 42);
  assert.equal(got, 42);
  assert.equal(existsSync(lock), false);
  await assert.rejects(
    withFileLock(ctx, lock, OPTS, () => {
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(existsSync(lock), false);
});
