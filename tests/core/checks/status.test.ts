// Tests for core/checks/status.ts — the *.status readers of
// check-all.sh:85-112 / check-details.sh:94-107.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  backupStatus,
  manualBackupStatus,
} from '../../../core/checks/status.ts';
import { makeCtx } from '../../helpers.ts';

const auditDir = (ctx: { adminAuditDir: string }) => {
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  return ctx.adminAuditDir;
};

void test('backupStatus parses TS/COUNT/FREE', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(
    join(dir, 'backup.status'),
    'TS=1700000000\nCOUNT=42\nFREE=87\n',
  );
  assert.deepEqual(backupStatus(ctx), {
    count: '42',
    free: '87',
    ts: 1700000000,
  });
});

void test('a TELEPORTER= line in an old status file is ignored', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(
    join(dir, 'backup.status'),
    'TS=1700000000\nSIZE=7\nCOUNT=1\nFREE=9G\nTELEPORTER=missing\n',
  );
  assert.deepEqual(backupStatus(ctx), {
    count: '1',
    free: '9G',
    ts: 1700000000,
  });
  writeFileSync(
    join(dir, 'manual-backup.status'),
    'TS=1700000000\nTELEPORTER=missing\n',
  );
  assert.deepEqual(manualBackupStatus(ctx), { ts: 1700000000 });
});

void test('missing/unreadable status files → null', () => {
  const { ctx } = makeCtx();
  auditDir(ctx);
  assert.equal(backupStatus(ctx), null);
  assert.equal(manualBackupStatus(ctx), null);
});

void test('non-numeric TS → 0 like ${TS:-0} arithmetic', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(join(dir, 'manual-backup.status'), 'TS=never\n');
  assert.deepEqual(manualBackupStatus(ctx), { ts: 0 });
});

void test('keys outside ^KEY= are ignored', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(join(dir, 'backup.status'), 'XTS=5\nTS=9 extra\nCOUNT=3\n');
  // 'TS=9 extra' is not ^[0-9]+$ → 0; COUNT keeps raw remainder
  assert.deepEqual(backupStatus(ctx), {
    count: '3',
    free: '',
    ts: 0,
  });
});
