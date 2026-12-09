// Tests for commands/system/backup.ts — the exact
// stdout/stderr/exit through runMain; the spawn sequence and typed
// results live in tests/core/system/backups.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/backup.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const DF_TABLE =
  'Filesystem  Size  Used Avail Use% Mounted on\n' +
  '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n';
const DF_LAST = '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup';

const seedCtx = (withArchive: boolean) => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  if (withArchive) {
    writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  }
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  return ctx;
};

void test('backup prints backup: + df line, exits 0', async () => {
  const ctx = seedCtx(true);
  const { runner } = makeRunner({
    [programPaths.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [programPaths.find]: findHandler,
    [programPaths.mountpoint]: () => ({ code: 0 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    `backup: ${join(ctx.backupMountDir, 'infra', 'infra-backup-2026-11-14.tgz.age')}\n${DF_LAST}\n`,
  );
  assert.equal(stderrText(err), '');
});

void test('backup empty infra dir → diagnostic on stderr, exits 1', async () => {
  const ctx = seedCtx(false);
  const { runner } = makeRunner({
    [programPaths.df]: () => ({ stdout: DF_TABLE }),
    [programPaths.find]: findHandler,
    [programPaths.mountpoint]: () => ({ code: 0 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    `ls: cannot access '${join(ctx.backupMountDir, 'infra')}/infra-backup-*.tgz.age': No such file or directory\n`,
  );
  assert.equal(
    stdoutText(out),
    `backup: ${join(ctx.backupMountDir, 'infra', 'infra-backup-2026-11-14.tgz.age')}\n${DF_LAST}\n`,
  );
});

void test('backup failed data.sqlite snapshot warns on stderr, exits 0', async () => {
  const ctx = seedCtx(true);
  // a corrupt store path → snapshotState 'failed', the archive still ships
  writeFileSync(ctx.dataDb, 'not a sqlite file');
  const { runner } = makeRunner({
    [programPaths.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [programPaths.find]: findHandler,
    [programPaths.mountpoint]: () => ({ code: 0 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    `backup: ${join(ctx.backupMountDir, 'infra', 'infra-backup-2026-11-14.tgz.age')}\n${DF_LAST}\n`,
  );
  assert.equal(
    stderrText(err),
    'warning: data.sqlite snapshot failed — this backup has no data recovery path\n',
  );
});

void test('backup mount failure → ExecError through runMain', async () => {
  const ctx = seedCtx(true);
  const { runner } = makeRunner({
    [programPaths.mount]: () => ({ code: 1 }),
    [programPaths.mountpoint]: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    `${programPaths.mount} ${ctx.backupMountDir} exited with code 1\n`,
  );
  assert.equal(stdoutText(out), '');
});

void test('backup encrypt failure → ExecError through runMain', async () => {
  const ctx = seedCtx(true);
  const out = join(
    ctx.backupMountDir,
    'infra',
    'infra-backup-2026-11-14.tgz.age',
  );
  const { runner } = makeRunner({
    [programPaths.age]: () => ({ code: 1 }),
    [programPaths.find]: findHandler,
    [programPaths.mountpoint]: () => ({ code: 0 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out: outIo } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    `${programPaths.age} -R ${ctx.backupRecipient} -o ${out} exited with code 1\n`,
  );
  assert.equal(stdoutText(outIo), '');
});
