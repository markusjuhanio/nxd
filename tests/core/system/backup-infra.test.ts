// Tests for core/system/backup-infra.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import {
  backupInfra,
  collectState,
  infraList,
} from '../../../core/system/backup-infra.ts';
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

void test('backup-infra manual', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'opt', 'nxd', 'dns'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'etc', 'pihole'), { recursive: true });
  mkdirSync(ctx.backupOutDir, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({});
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupInfra(ctx, [], io), 0);
  // the state commands in 4f2724a:dns/scripts/system/backup-infra.sh:9-16 order
  assert.deepEqual(calls[0]?.argv, [bin.ufw, 'status', 'numbered']);
  assert.deepEqual(calls[1]?.argv, [bin.crontab, '-l', '-u', 'root']);
  assert.deepEqual(calls[2]?.argv, [bin.crontab, '-l', '-u', 'markus']);
  assert.deepEqual(calls[3]?.argv, [bin.dpkg, '--get-selections']);
  assert.deepEqual(calls[4]?.argv, [bin.aptMark, 'showhold']);
  assert.deepEqual(calls[5]?.argv, [bin.ip, '-br', 'addr']);
  assert.deepEqual(calls[6]?.argv, [
    bin.nmcli,
    '-f',
    'NAME,TYPE,DEVICE',
    'connection',
    'show',
  ]);
  assert.deepEqual(calls[7]?.argv, [
    bin.systemctl,
    'list-unit-files',
    '--state=enabled,masked',
    '--no-legend',
  ]);
  // the versions group (4f2724a:dns/scripts/system/backup-infra.sh:18-19)
  assert.deepEqual(calls[8]?.argv, [bin.uname, '-a']);
  assert.deepEqual(calls[9]?.argv, [bin.caddy, 'version']);
  assert.deepEqual(calls[10]?.argv, [bin.dnsdist, '--version']);
  assert.deepEqual(calls[11]?.argv, [bin.unbound, '-V']);
  assert.deepEqual(calls[12]?.argv, [bin.pihole, '-v']);
  assert.deepEqual(calls[13]?.argv, [bin.piholeFtl, '--teleporter']);
  // 4f2724a:dns/scripts/system/backup-infra.sh:34-37 — tar czf files.tgz -C <root> with the four
  // excludes and only the existing LIST paths, in table order
  const tarArgv = calls[14]?.argv ?? [];
  assert.equal(tarArgv[0], bin.tar);
  assert.equal(tarArgv[1], 'czf');
  assert.match(tarArgv[2] ?? '', /files\.tgz$/);
  assert.deepEqual(tarArgv.slice(3), [
    '-C',
    ctx.backupRoot,
    '--exclude=etc/pihole/pihole-FTL.db*',
    '--exclude=etc/pihole/gravity*.db',
    '--exclude=etc/pihole/listsCache',
    '--exclude=usr/local/bin/dnsproxy',
    'etc/caddy',
    'opt/nxd/dns',
    'etc/pihole',
  ]);
  // 4f2724a:dns/scripts/system/backup-infra.sh:45 — tar | gpg pipe in the workdir, last stdout off
  assert.deepEqual(calls[15]?.argv, [bin.tar, 'czf', '-', '.']);
  assert.equal(typeof calls[15]?.options.cwd, 'string');
  assert.deepEqual(calls[15]?.options.stdio, ['ignore', 'pipe', 'inherit']);
  const gpgOut = join(ctx.backupOutDir, 'infra-backup-2026-11-14.tgz.gpg');
  assert.deepEqual(calls[16]?.argv, [
    bin.gpg,
    '--pinentry-mode',
    'loopback',
    '--symmetric',
    '--cipher-algo',
    'AES256',
    '-o',
    gpgOut,
  ]);
  assert.deepEqual(calls[16]?.options.stdio, ['pipe', 'ignore', 'inherit']);
  // 4f2724a:dns/scripts/system/backup-infra.sh:46-47
  assert.deepEqual(calls[17]?.argv, [bin.chown, 'markus:', gpgOut]);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'manual-backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
  assert.equal(
    statSync(join(ctx.adminAuditDir, 'manual-backup.status')).mode & 0o777,
    0o644,
  );
  assert.equal(outText(out), `backup: ${gpgOut}\n`);
  // the mktemp workdir is removed on the normal exit path too
  assert.equal(existsSync(dirname(tarArgv[2] ?? '')), false);
});

void test('backup-infra auto', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupInfra(ctx, ['auto'], io), 0);
  const ageOut = join(
    ctx.backupMountDir,
    'infra',
    'infra-backup-2026-11-14.tgz.age',
  );
  // 4f2724a:dns/scripts/system/backup-infra.sh:41-43 — mountpoint ok → mkdir -p + tar | age pipe
  assert.equal(statSync(join(ctx.backupMountDir, 'infra')).isDirectory(), true);
  assert.deepEqual(calls.at(-2)?.argv, [bin.tar, 'czf', '-', '.']);
  assert.deepEqual(calls.at(-1)?.argv, [
    bin.age,
    '-R',
    ctx.backupRecipient,
    '-o',
    ageOut,
  ]);
  assert.equal(outText(out), `backup: ${ageOut}\n`);
  // the auto path does not write manual-backup.status (:44 vs :47)
  assert.equal(
    existsSync(join(ctx.adminAuditDir, 'manual-backup.status')),
    false,
  );
});

void test('backup-infra auto unmounted disk', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await backupInfra(ctx, ['auto'], io), 1);
  assert.equal(errText(err), 'backup disk not mounted\n');
  // state collection and files.tgz already ran (bash order), but the
  // last call is the mountpoint guard and there is no encrypt pipe
  assert.deepEqual(calls.at(-1)?.argv, [
    bin.mountpoint,
    '-q',
    ctx.backupMountDir,
  ]);
  assert.equal(calls.at(-2)?.argv[0], bin.tar);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.age),
    false,
  );
});

void test('backup-infra teleporter failure', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(ctx.backupOutDir, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.piholeFtl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // 4f2724a:dns/scripts/system/backup-infra.sh:20 — the `|| echo` keeps the run going
  assert.equal(await backupInfra(ctx, [], io), 0);
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.gpg),
    true,
  );
});

void test('backup-infra collectState writes the state files', async () => {
  const { ctx } = makeCtx({}, NOW);
  const work = mkdtempSync(join(tmpdir(), 'collect-state-'));
  const { runner } = makeRunner({
    [bin.crontab]: () => ({ code: 1, stdout: 'partial\n' }),
    [bin.dnsdist]: () => ({ stdout: 'dnsdist 1.9\nsecond line\n' }),
    [bin.piholeFtl]: () => ({ code: 1 }),
    [bin.ufw]: () => ({ stdout: 'Status: active\n' }),
    [bin.unbound]: () => ({ stdout: 'Version 1.2\nmore\n' }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  await collectState(ctx, work, io);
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
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
});

void test('backup-infra infraList filters to existing paths', () => {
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
