// Tests for core/system/restore-test.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkTree, restoreTest } from '../../../core/system/restore-test.ts';
import {
  errText,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('restore-test usage errors', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'a.tgz.gpg');
  writeFileSync(bak, 'x');
  const cases: string[][] = [
    [],
    ['--key'],
    [bak, 'second'],
    [join(dir, 'missing.tgz.gpg')],
    ['-h'],
  ];
  for (const args of cases) {
    const { err, io } = makeIo();
    // 4f2724a:dns/scripts/system/restore-test.sh:8 — usage() exits 2, even for -h
    assert.equal(await restoreTest(ctx, args, io), 2, JSON.stringify(args));
    assert.equal(
      errText(err),
      'usage: restore-test.ts [--key <age-identity-file>] <backup-file>\n',
      JSON.stringify(args),
    );
  }
});

void test('restore-test decrypt failures', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const zip = join(dir, 'b.zip');
  writeFileSync(zip, 'x');
  let io = makeIo();
  assert.equal(await restoreTest(ctx, [zip], io.io), 1);
  assert.equal(
    outText(io.out),
    'FAIL decrypt: unknown backup type (expected .gpg or .age)\n',
  );
  const age = join(dir, 'b.tgz.age');
  writeFileSync(age, 'x');
  io = makeIo();
  assert.equal(await restoreTest(ctx, [age], io.io), 1);
  assert.equal(
    outText(io.out),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
  // --key given but the key file does not exist → same FAIL
  io = makeIo();
  assert.equal(
    await restoreTest(ctx, ['--key', join(dir, 'nokey'), age], io.io),
    1,
  );
  assert.equal(
    outText(io.out),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
});

void test('restore-test gpg failure filters stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.gpg');
  writeFileSync(bak, 'x');
  const { calls, runner } = makeRunner({
    gpg: () => ({
      code: 1,
      stderr:
        'gpg: decryption failed: passphrase needed\n' +
        'gpg: Pinentry error\n' +
        'real error 1\nreal error 2\nreal error 3\n' +
        'real error 4\nreal error 5\nreal error 6\n',
    }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTest(ctx, [bak], io), 1);
  // 4f2724a:dns/scripts/system/restore-test.sh:34 — `gpg -d -o <outer> <bak>`; the err filter is
  // sed 's/^/  /' | grep -v 'passphrase\|Pinentry' | head -5
  assert.deepEqual(calls[0]?.argv.slice(0, 2), ['gpg', '-d']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.equal(
    outText(out),
    `FAIL decrypt: gpg could not decrypt ${bak}\n` +
      '  real error 1\n  real error 2\n  real error 3\n' +
      '  real error 4\n  real error 5\n',
  );
});

void test('restore-test age failure shows raw head -3 stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'AGE-SECRET-KEY-x');
  const { calls, runner } = makeRunner({
    age: () => ({ code: 1, stderr: 'err1\nerr2\nerr3\nerr4\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTest(ctx, ['--key', key, bak], io), 1);
  // 4f2724a:dns/scripts/system/restore-test.sh:38 — `age -d -i <key> -o <outer> <bak>`, head -3 raw
  assert.deepEqual(calls[0]?.argv.slice(0, 3), ['age', '-d', '-i']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.equal(
    outText(out),
    `FAIL decrypt: age could not decrypt ${bak}\nerr1\nerr2\nerr3\n`,
  );
});

void test('restore-test outer extract failure', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  const { runner } = makeRunner({
    tar: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTest(ctx, ['--key', key, bak], io), 1);
  assert.equal(
    outText(out),
    'FAIL extract: outer archive is not a readable tar\n',
  );
});

// a full-pass fixture: files.tgz + a zip in the outer root, every
// need_dir/need_file path and one cert leaf inside rootfs
const makeBackupFixture = (root: string, rootfs: string): void => {
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  writeFileSync(join(root, 'files.tgz'), 'tgz');
  writeFileSync(join(root, 'teleporter-2026.zip'), 'zip');
  mkdirSync(join(root, 'state'), { recursive: true });
  for (const f of ['packages.txt', 'versions.txt', 'hostname.txt', 'ufw.txt']) {
    writeFileSync(join(root, 'state', f), 'x');
  }
  for (const d of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
    'opt/nxd/dns/data',
    'etc/caddy',
    'etc/pihole',
    'etc/dnsdist',
    'etc/unbound',
    'etc/systemd/system',
    'etc/ufw',
    'etc/cron.d',
    'etc/ssh',
    'etc/NetworkManager/system-connections',
    'home/markus/configs',
    'home/markus/.ssh',
    'var/spool/cron/crontabs',
    'etc/apt/apt.conf.d/20auto-upgrades',
    'etc/apt/sources.list.d',
    'etc/apt/preferences.d',
    'etc/apt/keyrings',
    'etc/dnsdist/tls',
    'usr/local/bin',
    'usr/local/sbin',
    'srv/profile',
  ]) {
    mkdirSync(join(rootfs, d), { recursive: true });
  }
  for (const f of [
    'opt/nxd/dns/data/users.lua',
    'opt/nxd/dns/data/limits.lua',
    'opt/nxd/dns/backup-recipient.txt',
    'etc/caddy/Caddyfile',
    'etc/dnsdist/dnsdist.conf',
    'etc/ufw/before.rules',
    'etc/cron.d/nxd',
    'etc/resolv.conf',
    'var/spool/cron/crontabs/root',
  ]) {
    writeFileSync(join(rootfs, f), 'x');
  }
  mkdirSync(
    join(rootfs, 'var/lib/caddy/.local/share/caddy/certificates/ca1/leaf1'),
    { recursive: true },
  );
};

void test('restore-test checkTree full pass', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root');
  const rootfs = join(dir, 'rt-rootfs');
  makeBackupFixture(root, rootfs);
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 0);
  assert.equal(
    outText(out),
    'PASS files.tgz\n' +
      'PASS teleporter zip (1 found)\n' +
      'PASS etc/\n' +
      'PASS opt/\n' +
      'PASS srv/\n' +
      'PASS usr/local/\n' +
      'PASS var/lib/caddy/\n' +
      'PASS var/lib/admin-audit/\n' +
      'PASS home/markus/\n' +
      'PASS opt/nxd/dns/\n' +
      'PASS opt/nxd/dns/data/\n' +
      'PASS opt/nxd/dns/data/users.lua\n' +
      'PASS opt/nxd/dns/data/limits.lua\n' +
      'PASS opt/nxd/dns/backup-recipient.txt\n' +
      'PASS etc/caddy/Caddyfile\n' +
      'PASS etc/pihole/\n' +
      'PASS etc/dnsdist/dnsdist.conf\n' +
      'PASS etc/unbound/\n' +
      'PASS etc/systemd/system/\n' +
      'PASS etc/ufw/\n' +
      'PASS etc/ufw/before.rules\n' +
      'PASS etc/cron.d/nxd\n' +
      'PASS etc/resolv.conf\n' +
      'PASS caddy wildcard certs (1)\n' +
      'INFO state/packages.txt: present\n' +
      'INFO state/versions.txt: present\n' +
      'INFO state/hostname.txt: present\n' +
      'INFO state/ufw.txt: present\n' +
      'INFO etc/ssh/: present\n' +
      'INFO etc/NetworkManager/system-connections/: present\n' +
      'INFO home/markus/configs/: present\n' +
      'INFO home/markus/.ssh/: present\n' +
      'INFO var/spool/cron/crontabs/root: present\n' +
      'INFO etc/apt/apt.conf.d/20auto-upgrades: present\n' +
      'INFO etc/apt/sources.list.d/: present\n' +
      'INFO etc/apt/preferences.d/: present\n' +
      'INFO etc/apt/keyrings/: present\n' +
      'INFO etc/dnsdist/tls/: present\n' +
      'INFO usr/local/bin/: present\n' +
      'INFO usr/local/sbin/: present\n' +
      'INFO srv/profile/: present\n' +
      '---\n' +
      'result: 24 passed, 0 failed\n',
  );
});

void test('restore-test checkTree missing consumer item', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root2');
  const rootfs = join(dir, 'rt-rootfs2');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(rootfs, 'etc/resolv.conf'));
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 1);
  const text = outText(out);
  assert.ok(
    text.includes(
      'FAIL etc/resolv.conf (needed by manual/05-recovery.md:73)\n',
    ),
  );
  assert.ok(text.endsWith('result: 23 passed, 1 failed\n'));
});

void test('restore-test checkTree empty dirs', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root3');
  const rootfs = join(dir, 'rt-rootfs3');
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 1);
  const text = outText(out);
  // 4f2724a:dns/scripts/system/restore-test.sh:49-61 — both outer checks FAIL on an empty root
  assert.ok(
    text.includes('FAIL files.tgz (needed by manual/05-recovery.md:40)\n'),
  );
  assert.ok(
    text.includes(
      'FAIL teleporter zip (needed by 04-operations-and-deploy.md:139)\n',
    ),
  );
  // absent INFO items carry their note
  assert.ok(
    text.includes(
      'INFO etc/dnsdist/tls/: absent (recreated by core/system/sync-dnsdist-cert.ts:37)\n',
    ),
  );
  assert.ok(
    text.includes('INFO srv/profile/: absent (covered by srv/ check)\n'),
  );
  assert.ok(text.endsWith('result: 0 passed, 24 failed\n'));
});
