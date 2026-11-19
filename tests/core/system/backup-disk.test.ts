// Tests for core/system/backup-disk.ts — typed results; the exact
// stdout/stderr/exit pins live in tests/commands/system/backup-disk.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { backupDisk } from '../../../core/system/backup-disk.ts';
import { TELEPORTER_MISSING } from '../../../core/system/backup-infra.ts';
import {
  bin,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const DF_TABLE =
  'Filesystem  Size  Used Avail Use% Mounted on\n' +
  '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n';
const DF_LAST = '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup';

void test('backup-disk', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const oldAge = join(infra, 'infra-backup-2026-11-05.tgz.age');
  const newAge = join(infra, 'infra-backup-2026-11-13.tgz.age');
  writeFileSync(oldAge, 'OLD');
  writeFileSync(newAge, 'NEWDATA');
  const t9 = new Date(Date.now() - 9 * 86400000);
  utimesSync(oldAge, t9, t9);
  const { calls, runner } = makeRunner({
    [bin.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 1 }),
    [process.execPath]: () => ({ stdout: `backup: ${newAge}\n` }),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  assert.equal(r.kind, 'ok');
  assert.deepEqual(r.child, { code: 0, signal: null });
  assert.equal(r.childOutput, `backup: ${newAge}\n`);
  assert.equal(r.dfLine, DF_LAST);
  assert.equal(r.errLine, null);
  // 4f2724a:dns/scripts/system/backup-disk.sh:5 — mountpoint said not-mounted → mount ran
  assert.deepEqual(calls[0]?.argv, [bin.mountpoint, '-q', ctx.backupMountDir]);
  assert.deepEqual(calls[1]?.argv, [bin.mount, ctx.backupMountDir]);
  // 4f2724a:dns/scripts/system/backup-disk.sh:7 — the child spawn: node <ctx.binDir>/backup-infra auto
  const childArgv = calls[2]?.argv ?? [];
  assert.equal(childArgv[0], process.execPath);
  assert.equal(childArgv[1], join(ctx.binDir, 'backup-infra'));
  assert.equal(childArgv[2], 'auto');
  // 4f2724a:dns/scripts/system/backup-disk.sh:9-11
  assert.deepEqual(calls[3]?.argv, [
    bin.rsync,
    '-a',
    '--delete',
    `${ctx.adminAuditDir}/`,
    `${join(ctx.backupMountDir, 'admin-audit')}/`,
  ]);
  assert.deepEqual(calls[4]?.argv, [
    bin.find,
    join(ctx.backupMountDir, 'infra'),
    '-name',
    'infra-backup-*.tgz.age',
    '-mtime',
    '+7',
    '-delete',
  ]);
  assert.deepEqual(calls[5]?.argv, [bin.df, '-h', ctx.backupMountDir]);
  // the >7d archive is pruned, the fresh one kept
  assert.equal(existsSync(oldAge), false);
  assert.equal(existsSync(newAge), true);
  // 4f2724a:dns/scripts/system/backup-disk.sh:13-18 — TS/SIZE/COUNT/FREE after the prune
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nSIZE=7\nCOUNT=1\nFREE=9G\n`,
  );
  // the disk is unmounted again on the success path too
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk already mounted', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  assert.equal(r.kind, 'ok');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.mount),
    false,
  );
});

void test('backup-disk teleporter-degraded run', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const newAge = join(infra, 'infra-backup-2026-11-13.tgz.age');
  writeFileSync(newAge, 'NEWDATA');
  const { calls, runner } = makeRunner({
    [bin.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({
      code: 1,
      stdout: `backup: ${newAge}\n${TELEPORTER_MISSING}\n`,
    }),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  // option b: the marker makes the run degraded, not failed — the
  // post-steps still ran
  assert.equal(r.kind, 'teleporter');
  assert.deepEqual(r.child, { code: 1, signal: null });
  assert.equal(r.childOutput, `backup: ${newAge}\n${TELEPORTER_MISSING}\n`);
  assert.equal(r.dfLine, DF_LAST);
  assert.equal(r.errLine, null);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    true,
  );
  assert.equal(
    calls.some((c) => c.argv[0] === bin.find),
    true,
  );
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nSIZE=7\nCOUNT=1\nFREE=9G\nTELEPORTER=missing\n`,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk child failure still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ code: 1, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  assert.equal(r.kind, 'failed');
  assert.deepEqual(r.child, { code: 1, signal: null });
  // the child's stdout is still forwarded, then the run stops
  assert.equal(r.childOutput, 'partial\n');
  assert.equal(r.dfLine, null);
  assert.equal(r.errLine, null);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    false,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk signalled child still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ signal: 'SIGTERM', stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  assert.equal(r.kind, 'failed');
  assert.deepEqual(r.child, { code: null, signal: 'SIGTERM' });
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    false,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk marker only counts on a failed child', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    // a clean child that happens to print the marker text is not degraded
    [process.execPath]: () => ({ stdout: `${TELEPORTER_MISSING}\n` }),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  assert.equal(r.kind, 'ok');
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nSIZE=1\nCOUNT=1\nFREE=\n`,
  );
});

void test('backup-disk empty infra dir', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.df]: () => ({ stdout: DF_TABLE }),
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const r = await backupDisk(ctx);
  // 4f2724a:dns/scripts/system/backup-disk.sh:12 — the ls glob finds nothing → diagnostic + pipefail
  assert.equal(r.kind, 'empty');
  assert.equal(
    r.errLine,
    `ls: cannot access '${join(ctx.backupMountDir, 'infra')}/infra-backup-*.tgz.age': No such file or directory`,
  );
  assert.equal(r.dfLine, DF_LAST);
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'backup.status')), false);
});
