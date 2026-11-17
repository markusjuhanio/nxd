// Tests for core/system/save-admin-log.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { localYmdHms } from '../../../core/pure/format.ts';
import { saveAdminLog } from '../../../core/system/save-admin-log.ts';
import { bin, FIXTURE_NOW, makeCtx, makeRunner } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('save-admin-log', async () => {
  const { ctx } = makeCtx({}, NOW);
  const line = '2026-11-14T12:00:01+03:00 mini sudo[1]: x\n';
  const { calls, runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: line }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLog(ctx), 0);
  // no admin-log.status → no --since; the cursor is gone
  assert.deepEqual(calls[0]?.argv, [
    bin.journalctl,
    '-o',
    'short-iso',
    '_SYSTEMD_UNIT=ssh.service',
    '+',
    '_COMM=sudo',
    '+',
    '_COMM=su',
    '+',
    '_COMM=login',
  ]);
  assert.equal(readFileSync(join(ctx.adminAuditDir, 'auth.log'), 'utf8'), line);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
});

void test('save-admin-log sorts batch and dedups', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const old = '2026-11-14T10:00:00+03:00 mini sudo[1]: old';
  writeFileSync(
    join(ctx.adminAuditDir, 'auth.log'),
    `${old}\n-- No entries --\n`,
  );
  // journalctl order is broken across boots: newest timestamp first;
  // `old` is already in auth.log and must be deduped
  const out =
    '2026-11-14T12:00:00+03:00 mini sudo[3]: new\n' +
    '2026-11-14T10:30:00+03:00 mini sudo[4]: mid2\n' +
    '2026-11-14T11:00:00+03:00 mini sudo[2]: mid\n' +
    `${old}\n` +
    '-- No entries --\n';
  const { runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: out }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLog(ctx), 0);
  // appended in timestamp order; `old` and '-- No entries --' are skipped
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'auth.log'), 'utf8'),
    `${old}\n-- No entries --\n` +
      '2026-11-14T10:30:00+03:00 mini sudo[4]: mid2\n' +
      '2026-11-14T11:00:00+03:00 mini sudo[2]: mid\n' +
      '2026-11-14T12:00:00+03:00 mini sudo[3]: new\n',
  );
});

void test('save-admin-log --since window and status advance', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const prevTs = Math.floor(NOW / 1000) - 7200;
  writeFileSync(join(ctx.adminAuditDir, 'admin-log.status'), `TS=${prevTs}\n`);
  const { calls, runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLog(ctx), 0);
  const argv = calls[0]?.argv ?? [];
  const i = argv.indexOf('--since');
  assert.equal(argv[i + 1], localYmdHms((prevTs - 3600) * 1000));
  // empty output appends nothing, but the status still advances to now
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
});

void test('save-admin-log journalctl failure', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'TS=1\n');
  const { runner } = makeRunner({
    [bin.journalctl]: () => ({ code: 1, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  // nonzero exit → nothing appended, status untouched so the window self-heals
  assert.equal(await saveAdminLog(ctx), 1);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'auth.log')), false);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    'TS=1\n',
  );
});
