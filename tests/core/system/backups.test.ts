// Tests for core/system/backups.ts — typed results; the exact
// stdout/stderr/exit pins live in tests/commands/system/backup.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { ExecError } from '../../../core/runtime/exec.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  backup,
  collectState,
  infraList,
  snapshotDataDb,
} from '../../../core/system/backups.ts';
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

void test('backup', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'opt', 'nxd', 'dns'), { recursive: true });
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
  });
  ctx.runner = runner;
  const out = join(infra, 'infra-backup-2026-11-14.tgz.age');
  const r = await backup(ctx);
  assert.equal(r.kind, 'ok');
  assert.equal(r.out, out);
  assert.equal(r.dfLine, DF_LAST);
  assert.equal(r.errLine, null);
  // the full spawn order: mount guard → state cmds → files.tgz →
  // tar | age pipe → admin-audit mirror → prune → df ×2 → umount
  assert.deepEqual(
    calls.map((c) => c.argv[0]),
    [
      bin.mountpoint,
      bin.mount,
      bin.ufw,
      bin.crontab,
      bin.crontab,
      bin.dpkg,
      bin.aptMark,
      bin.ip,
      bin.nmcli,
      bin.systemctl,
      bin.uname,
      bin.caddy,
      bin.dnsdist,
      bin.unbound,
      bin.tar,
      bin.tar,
      bin.age,
      bin.rsync,
      bin.find,
      bin.df,
      bin.df,
      bin.umount,
    ],
  );
  // backup-disk.sh:5 — mountpoint said not-mounted → mount ran
  assert.deepEqual(calls[0]?.argv, [bin.mountpoint, '-q', ctx.backupMountDir]);
  assert.deepEqual(calls[1]?.argv, [bin.mount, ctx.backupMountDir]);
  // the state commands in 4f2724a:dns/scripts/system/backup-infra.sh:9-16 order
  assert.deepEqual(calls[2]?.argv, [bin.ufw, 'status', 'numbered']);
  assert.deepEqual(calls[3]?.argv, [bin.crontab, '-l', '-u', 'root']);
  assert.deepEqual(calls[4]?.argv, [bin.crontab, '-l', '-u', 'markus']);
  // 4f2724a:dns/scripts/system/backup-infra.sh:34-37 — tar czf files.tgz -C <root> with the
  // excludes and only the existing LIST paths, in table order
  const tarArgv = calls[14]?.argv ?? [];
  assert.equal(tarArgv[0], bin.tar);
  assert.equal(tarArgv[1], 'czf');
  assert.match(tarArgv[2] ?? '', /files\.tgz$/);
  assert.deepEqual(tarArgv.slice(3), [
    '-C',
    ctx.backupRoot,
    '--exclude=usr/local/bin/dnsproxy',
    'etc/caddy',
    'opt/nxd/dns',
  ]);
  // 4f2724a:dns/scripts/system/backup-infra.sh:45 — tar | age pipe in the workdir, last stdout off
  assert.deepEqual(calls[15]?.argv, [bin.tar, 'czf', '-', '.']);
  assert.equal(typeof calls[15]?.options.cwd, 'string');
  assert.deepEqual(calls[15]?.options.stdio, ['ignore', 'pipe', 'inherit']);
  assert.deepEqual(calls[16]?.argv, [
    bin.age,
    '-R',
    ctx.backupRecipient,
    '-o',
    out,
  ]);
  assert.deepEqual(calls[16]?.options.stdio, ['pipe', 'ignore', 'inherit']);
  // 4f2724a:dns/scripts/system/backup-disk.sh:9-11 — the admin-audit mirror
  assert.deepEqual(calls[17]?.argv, [
    bin.rsync,
    '-a',
    '--delete',
    `${ctx.adminAuditDir}/`,
    `${join(ctx.backupMountDir, 'admin-audit')}/`,
  ]);
  assert.deepEqual(calls[18]?.argv, [
    bin.find,
    join(ctx.backupMountDir, 'infra'),
    '-name',
    'infra-backup-*.tgz.age',
    '-mtime',
    '+7',
    '-delete',
  ]);
  assert.deepEqual(calls[19]?.argv, [bin.df, '-h', ctx.backupMountDir]);
  assert.deepEqual(calls[20]?.argv, [
    bin.df,
    '-h',
    '--output=avail',
    ctx.backupMountDir,
  ]);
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
  // the mktemp workdir is removed on the normal exit path too
  assert.equal(existsSync(dirname(tarArgv[2] ?? '')), false);
});

void test('backup already mounted', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  const r = await backup(ctx);
  assert.equal(r.kind, 'ok');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.mount),
    false,
  );
  // the quirk is kept: an already-mounted disk is still unmounted
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup empty infra dir', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.df]: () => ({ stdout: DF_TABLE }),
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  const r = await backup(ctx);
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

void test('backup mount failure throws before the trap', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.mount]: () => ({ code: 1 }),
    [bin.mountpoint]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  await assert.rejects(backup(ctx), (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.deepEqual(err.argv, [bin.mount, ctx.backupMountDir]);
    return true;
  });
  // the trap is not hooked yet: no state commands, no umount
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.mountpoint, '-q', ctx.backupMountDir],
      [bin.mount, ctx.backupMountDir],
    ],
  );
});

void test('backup encrypt failure still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { calls, runner } = makeRunner({
    [bin.age]: () => ({ code: 1 }),
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  await assert.rejects(backup(ctx), (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.equal(err.argv[0], bin.age);
    return true;
  });
  // the run stops at the failed pipe — no mirror/prune/status — and the
  // finally still unmounts
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    false,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'backup.status')), false);
});

void test('backup signalled encrypt still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.age]: () => ({ signal: 'SIGTERM' }),
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  await assert.rejects(backup(ctx), (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.equal(err.signal, 'SIGTERM');
    return true;
  });
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup umount failure still removes the workdir', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [bin.umount]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  await assert.rejects(backup(ctx), (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.deepEqual(err.argv, [bin.umount, ctx.backupMountDir]);
    return true;
  });
  // the mktemp workdir is removed even though umount failed — it holds
  // state/* + files.tgz
  const tarCall = calls.find((c) =>
    c.argv.some((a) => a.endsWith('files.tgz')),
  );
  assert.equal(existsSync(dirname(tarCall?.argv[2] ?? '')), false);
});

void test('backup collectState writes the state files', async () => {
  const { ctx } = makeCtx({}, NOW);
  const work = mkdtempSync(join(tmpdir(), 'collect-state-'));
  const { runner } = makeRunner({
    [bin.crontab]: () => ({ code: 1, stdout: 'partial\n' }),
    [bin.dnsdist]: () => ({ stdout: 'dnsdist 1.9\nsecond line\n' }),
    [bin.ufw]: () => ({ stdout: 'Status: active\n' }),
    [bin.unbound]: () => ({ stdout: 'Version 1.2\nmore\n' }),
  });
  ctx.runner = runner;
  await collectState(ctx, work);
  const s = join(work, 'state');
  assert.equal(readFileSync(join(s, 'ufw.txt'), 'utf8'), 'Status: active\n');
  // a `|| true` command still writes the stdout that arrived
  assert.equal(readFileSync(join(s, 'root-crontab.txt'), 'utf8'), 'partial\n');
  assert.equal(
    readFileSync(join(s, 'hostname.txt'), 'utf8'),
    `${hostname()}\n`,
  );
  // versions.txt: dnsdist/unbound keep their first line like | head -n1
  const v = readFileSync(join(s, 'versions.txt'), 'utf8');
  assert.ok(v.includes('dnsdist 1.9\n'));
  assert.ok(!v.includes('second line'));
  assert.ok(v.includes('Version 1.2\n'));
  assert.ok(!v.includes('more'));
});

void test('backup snapshotDataDb records absent/snapshot/failed', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const stateDir = join(dir, 'state-out');
  // no store → absent note, no data.sqlite, no throw
  await snapshotDataDb(ctx, stateDir);
  assert.equal(readFileSync(join(stateDir, 'data-db.txt'), 'utf8'), 'absent\n');
  assert.equal(existsSync(join(stateDir, 'data.sqlite')), false);
  // a real store → snapshot note + a valid readOnly-openable copy
  const db = openStore(ctx.dataDb);
  db.close();
  await snapshotDataDb(ctx, stateDir);
  assert.equal(
    readFileSync(join(stateDir, 'data-db.txt'), 'utf8'),
    'snapshot\n',
  );
  const snap = new DatabaseSync(join(stateDir, 'data.sqlite'), {
    readOnly: true,
  });
  try {
    const tables = snap
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('users'));
    assert.ok(tables.includes('profiles'));
  } finally {
    snap.close();
  }
  // garbage at the store path → failed note, no throw, and the partial
  // dest backup() created is removed so it cannot ship in the archive
  writeFileSync(ctx.dataDb, 'not a sqlite file');
  await snapshotDataDb(ctx, stateDir);
  assert.equal(readFileSync(join(stateDir, 'data-db.txt'), 'utf8'), 'failed\n');
  assert.equal(existsSync(join(stateDir, 'data.sqlite')), false);
});

void test('backup infraList filters to existing paths', () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'usr', 'local', 'bin'), {
    recursive: true,
  });
  writeFileSync(join(ctx.backupRoot, 'etc', 'motd'), 'x');
  // 4f2724a:dns/scripts/system/backup-infra.sh:23-32 — table order, missing entries dropped
  assert.deepEqual(infraList(ctx.backupRoot), [
    'etc/caddy',
    'etc/motd',
    'usr/local/bin',
  ]);
});
