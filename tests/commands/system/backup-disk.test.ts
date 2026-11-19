// Tests for commands/system/backup-disk.ts — the exact
// stdout/stderr/exit through runMain; the typed results live in
// tests/core/system/backup-disk.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/backup-disk.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { TELEPORTER_MISSING } from '../../../core/system/backup-infra.ts';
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

const DF_TABLE =
  'Filesystem  Size  Used Avail Use% Mounted on\n' +
  '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n';
const DF_LAST = '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup';

const seedCtx = () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const age = join(infra, 'infra-backup-2026-11-13.tgz.age');
  writeFileSync(age, 'x');
  return { age, ctx };
};

void test('backup-disk prints child output + df line, exits 0', async () => {
  const { age, ctx } = seedCtx();
  const { runner } = makeRunner({
    [bin.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ stdout: `backup: ${age}\n` }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(outText(out), `backup: ${age}\n${DF_LAST}\n`);
  assert.equal(errText(err), '');
});

void test('backup-disk child failure forwards output, exits child code', async () => {
  const { ctx } = seedCtx();
  const { runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ code: 7, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 7);
  assert.equal(outText(out), 'partial\n');
});

void test('backup-disk teleporter-degraded run, exits child code', async () => {
  const { age, ctx } = seedCtx();
  const { runner } = makeRunner({
    [bin.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : { stdout: DF_TABLE },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({
      code: 1,
      stdout: `backup: ${age}\n${TELEPORTER_MISSING}\n`,
    }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // option b: the run finishes its post-steps, then exits the child's 1
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    outText(out),
    `backup: ${age}\n${TELEPORTER_MISSING}\n${DF_LAST}\n`,
  );
  assert.equal(errText(err), '');
});

void test('backup-disk signalled child exits 128+n', async () => {
  const { ctx } = seedCtx();
  const { runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ signal: 'SIGTERM', stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, [], io),
    128 + constants.signals.SIGTERM,
  );
  assert.equal(outText(out), 'partial\n');
});

void test('backup-disk empty infra dir → diagnostic on stderr, exits 2', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { runner } = makeRunner({
    [bin.df]: () => ({ stdout: DF_TABLE }),
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 2);
  assert.equal(
    errText(err),
    `ls: cannot access '${join(ctx.backupMountDir, 'infra')}/infra-backup-*.tgz.age': No such file or directory\n`,
  );
  assert.equal(outText(out), `${DF_LAST}\n`);
});
