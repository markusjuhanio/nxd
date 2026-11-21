// Tests for core/store/publish.ts — writeStore, the one store write
// path: BEGIN IMMEDIATE commit → data.log audit → users.cdb+config.cdb
// bundle republish. Since C2-2 the generated .lua publish is gone; the
// tests that covered it moved out with the machinery.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { bin } from '../../../core/runtime/bin.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  loadStoreRows,
  openStore,
  setLimitRow,
} from '../../../core/store/db.ts';
import { writeStore } from '../../../core/store/publish.ts';
import { fixtureCtx, makeRunner } from '../../helpers.ts';

void test('writeStore commits, audits once, then republishes the bundle', async () => {
  const { ctx } = fixtureCtx();
  const value = await writeStore(
    ctx,
    (db) => {
      setLimitRow(db, 'new_user', '42');
      return 'ret';
    },
    { audit: 'rate-limit new_user 42' },
  );
  assert.equal(value, 'ret');
  // first publish is v1 (blocklist.cdb is a lists-update member; it
  // carries over once a version holds it)
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'users.cdb')));
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'config.cdb')));
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / rate-limit new_user 42\n$/);
  // the row is committed — visible from a fresh connection
  const db = openStore(ctx.dataDb);
  try {
    const rows = loadStoreRows(db);
    assert.ok(
      rows.limits.some((l) => l.key === 'new_user' && l.value === '42'),
    );
  } finally {
    db.close();
  }
});

void test('writeStore rolls back on mutation throw — no audit, no publish', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, 'ghost', '1');
        throw new Error('boom');
      },
      { audit: 'rate-limit ghost 1' },
    ),
    /boom/,
  );
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(
      loadStoreRows(db).limits.some((l) => l.key === 'ghost'),
      false,
    );
  } finally {
    db.close();
  }
});

void test('writeStore keeps the audit line when publish fails', async () => {
  const { ctx } = fixtureCtx();
  // install denied → the bundle publish throws after the commit and the
  // audit append already ran
  const { runner } = makeRunner({
    [bin.install]: () => ({ code: 1, stderr: 'install: denied\n' }),
  });
  ctx.runner = runner;
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, 'new_user', '42');
      },
      { audit: 'rate-limit new_user 42' },
    ),
  );
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / rate-limit new_user 42\n$/);
  const db = openStore(ctx.dataDb);
  try {
    assert.ok(
      loadStoreRows(db).limits.some(
        (l) => l.key === 'new_user' && l.value === '42',
      ),
    );
  } finally {
    db.close();
  }
});

void test('writeStore maps a busy store to NxdError', async () => {
  const { ctx } = fixtureCtx();
  const holder = openStore(ctx.dataDb);
  try {
    holder.exec('BEGIN IMMEDIATE');
    await assert.rejects(
      writeStore(ctx, () => 'never', { audit: 'a' }),
      (err: unknown) => {
        assert.ok(err instanceof NxdError);
        assert.match(err.message, /busy/);
        return true;
      },
    );
    holder.exec('ROLLBACK');
  } finally {
    holder.close();
  }
});
