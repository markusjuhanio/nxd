// Tests for core/checks/status.ts — the *.status readers of check-all
// and check-details.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { readBackupStatus } from '../../../core/checks/status.ts';
import { makeCtx } from '../../helpers.ts';

const auditDir = (ctx: { adminAuditDir: string }) => {
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  return ctx.adminAuditDir;
};

void test('readBackupStatus parses TS/COUNT/FREE', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(
    join(dir, 'backup.status'),
    'TS=1700000000\nCOUNT=42\nFREE=87\n',
  );
  assert.deepEqual(readBackupStatus(ctx), {
    count: '42',
    free: '87',
    timestampSeconds: 1700000000,
  });
});

void test('a TELEPORTER= line in an old status file is ignored', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(
    join(dir, 'backup.status'),
    'TS=1700000000\nSIZE=7\nCOUNT=1\nFREE=9G\nTELEPORTER=missing\n',
  );
  assert.deepEqual(readBackupStatus(ctx), {
    count: '1',
    free: '9G',
    timestampSeconds: 1700000000,
  });
});

void test('missing/unreadable status files → null', () => {
  const { ctx } = makeCtx();
  auditDir(ctx);
  assert.equal(readBackupStatus(ctx), null);
});

void test('keys outside ^KEY= are ignored', () => {
  const { ctx } = makeCtx();
  const dir = auditDir(ctx);
  writeFileSync(join(dir, 'backup.status'), 'XTS=5\nTS=9 extra\nCOUNT=3\n');
  // 'TS=9 extra' is not ^[0-9]+$ → 0; COUNT keeps raw remainder
  assert.deepEqual(readBackupStatus(ctx), {
    count: '3',
    free: '',
    timestampSeconds: 0,
  });
});
