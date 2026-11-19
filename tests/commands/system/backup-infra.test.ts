// Tests for commands/system/backup-infra.ts — the exact
// stdout/stderr/exit through runMain; the spawn sequence and typed
// results live in tests/core/system/backup-infra.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/backup-infra.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const seedCtx = () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(ctx.backupOutDir, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  return ctx;
};

void test('backup-infra manual prints backup: and exits 0', async () => {
  const ctx = seedCtx();
  const { runner } = makeRunner({});
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    outText(out),
    `backup: ${join(ctx.backupOutDir, 'infra-backup-2026-11-14.tgz.gpg')}\n`,
  );
  assert.equal(errText(err), '');
});

void test('backup-infra manual teleporter failure warns, exits 1', async () => {
  const ctx = seedCtx();
  const { runner } = makeRunner({
    [bin.piholeFtl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
  // a manual run has no marker line — the stderr text is its signal
  assert.equal(
    outText(out),
    `backup: ${join(ctx.backupOutDir, 'infra-backup-2026-11-14.tgz.gpg')}\n`,
  );
});

void test('backup-infra auto prints backup: and exits 0', async () => {
  const ctx = seedCtx();
  const { runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['auto'], io), 0);
  assert.equal(
    outText(out),
    `backup: ${join(ctx.backupMountDir, 'infra', 'infra-backup-2026-11-14.tgz.age')}\n`,
  );
  assert.equal(errText(err), '');
});

void test('backup-infra auto teleporter failure adds the marker', async () => {
  const ctx = seedCtx();
  const { runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [bin.piholeFtl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['auto'], io), 1);
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
  // the marker backup-disk greps back follows the backup: line
  assert.equal(
    outText(out),
    `backup: ${join(ctx.backupMountDir, 'infra', 'infra-backup-2026-11-14.tgz.age')}\n` +
      'teleporter: missing\n',
  );
});

void test('backup-infra auto unmounted disk → NxdError through runMain', async () => {
  const ctx = seedCtx();
  const { runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['auto'], io), 1);
  assert.equal(errText(err), 'backup disk not mounted\n');
  assert.equal(outText(out), '');
});
