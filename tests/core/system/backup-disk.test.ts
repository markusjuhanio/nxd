// Tests for core/system/backup-disk.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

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
import {
  bin,
  errText,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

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
        : {
            stdout:
              'Filesystem  Size  Used Avail Use% Mounted on\n' +
              '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n',
          },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 1 }),
    [process.execPath]: () => ({ stdout: `backup: ${newAge}\n` }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupDisk(ctx, [], io), 0);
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
  // the child's backup: line then the df last line
  assert.equal(
    outText(out),
    `backup: ${newAge}\n/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n`,
  );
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
  const { io } = makeIo();
  assert.equal(await backupDisk(ctx, [], io), 0);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.mount),
    false,
  );
});

void test('backup-disk child failure still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ code: 1, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupDisk(ctx, [], io), 1);
  // the child's stdout is still forwarded, then the run stops
  assert.equal(outText(out), 'partial\n');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    false,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk empty infra dir', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // 4f2724a:dns/scripts/system/backup-disk.sh:12 — the ls glob finds nothing → diagnostic + pipefail
  assert.equal(await backupDisk(ctx, [], io), 2);
  assert.equal(
    errText(err),
    `ls: cannot access '${join(ctx.backupMountDir, 'infra')}/infra-backup-*.tgz.age': No such file or directory\n`,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'backup.status')), false);
});
