// Tests for commands/system/restore-test.ts — arg parsing, the exact
// rendered text and exit codes through runMain; the typed outcomes
// live in tests/core/system/restore.test.ts.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/restore-test.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE_NOW,
  makeBackupFixture,
  makeCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const USAGE =
  'usage: restore-test.ts [--key <age-identity-file>] <backup-file>\n';

void test('restore-test usage errors → stderr line, exit 1', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  writeFileSync(bak, 'x');
  for (const args of [
    [] as string[],
    ['--key'],
    [bak, bak],
    ['-h'],
    ['--help'],
    [join(dir, 'missing.tgz.age')],
  ]) {
    const { err, io, out } = makeIo();
    assert.equal(await runMain(main, ctx, args, io), 1);
    assert.equal(stderrText(err), USAGE);
    assert.equal(stdoutText(out), '');
  }
});

void test('restore-test decrypt early failure prints lines, exits 1', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const zip = join(dir, 'b.zip');
  writeFileSync(zip, 'x');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [zip], io), 1);
  assert.equal(
    stdoutText(out),
    'FAIL decrypt: unknown backup type (expected .gpg or .age)\n',
  );
  assert.equal(
    stderrText(err),
    'FAIL decrypt: unknown backup type (expected .gpg or .age)\n',
  );
  // .age without --key → the same early shape
  const age = join(dir, 'b.tgz.age');
  writeFileSync(age, 'x');
  const io2 = makeIo();
  assert.equal(await runMain(main, ctx, [age], io2.io), 1);
  assert.equal(
    stdoutText(io2.out),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
  assert.equal(
    stderrText(io2.err),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
});

const FULL_PASS =
  'PASS files.tgz\n' +
  'PASS etc/\n' +
  'PASS opt/\n' +
  'PASS srv/\n' +
  'PASS usr/local/\n' +
  'PASS var/lib/caddy/\n' +
  'PASS var/lib/admin-audit/\n' +
  'PASS home/markus/\n' +
  'PASS opt/nxd/dns/\n' +
  'PASS opt/nxd/dns/data/\n' +
  'PASS state/data.sqlite\n' +
  'PASS opt/nxd/dns/backup-recipient.txt\n' +
  'PASS etc/caddy/Caddyfile\n' +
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
  'result: 21 passed, 0 failed\n';

void test('restore-test happy path prints the full report', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  // the fake tar plants the fixture when the outer tar is extracted
  const { runner } = makeRunner({
    tar: (argv) => {
      if (argv[1] === 'xf' && argv[3] === '-C') {
        makeBackupFixture(argv[4] ?? '', join(argv[4] ?? '', '../rootfs'));
      }
      return {};
    },
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [bak, '--key', key], io), 0);
  assert.equal(stdoutText(out), FULL_PASS);
  assert.equal(stderrText(err), '');
  // --key before <backup-file> works identically
  const { err: err2, io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['--key', key, bak], io2), 0);
  assert.equal(stdoutText(out2), FULL_PASS);
  assert.equal(stderrText(err2), '');
});

void test('restore-test failing checks exit 1 after the summary', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.gpg');
  writeFileSync(bak, 'x');
  // gpg ok, outer tar ok, but the root stays empty → every check fails
  const { runner } = makeRunner({});
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [bak], io), 1);
  assert.match(stdoutText(out), /\nresult: 0 passed, 20 failed\n$/);
  assert.equal(stderrText(err), '20 of 20 checks failed\n');
});
