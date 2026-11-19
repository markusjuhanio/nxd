// Tests for core/system/restore-test.ts — typed outcomes; the arg
// parsing and rendered text pins live in
// tests/commands/system/restore-test.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  checkRestoreTree,
  testRestore,
} from '../../../core/system/restore-test.ts';
import {
  FIXTURE_NOW,
  makeBackupFixture,
  makeCtx,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('testRestore decrypt failures → early lines', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const zip = join(dir, 'b.zip');
  writeFileSync(zip, 'x');
  assert.deepEqual(await testRestore(ctx, { backup: zip }), {
    kind: 'early',
    lines: ['FAIL decrypt: unknown backup type (expected .gpg or .age)'],
  });
  const age = join(dir, 'b.tgz.age');
  writeFileSync(age, 'x');
  // no --key, and a --key path that is not a file → the same FAIL
  for (const opts of [
    { backup: age },
    { backup: age, key: join(dir, 'nokey') },
  ]) {
    assert.deepEqual(await testRestore(ctx, opts), {
      kind: 'early',
      lines: ['FAIL decrypt: .age backup needs --key <identity-file>'],
    });
  }
});

void test('testRestore gpg failure filters stderr', async () => {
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
  const r = await testRestore(ctx, { backup: bak });
  // 4f2724a:dns/scripts/system/restore-test.sh:34 — `gpg -d -o <outer> <bak>`; the err filter is
  // sed 's/^/  /' | grep -v 'passphrase\|Pinentry' | head -5
  assert.deepEqual(calls[0]?.argv.slice(0, 2), ['gpg', '-d']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.deepEqual(r, {
    kind: 'early',
    lines: [
      `FAIL decrypt: gpg could not decrypt ${bak}`,
      '  real error 1',
      '  real error 2',
      '  real error 3',
      '  real error 4',
      '  real error 5',
    ],
  });
});

void test('testRestore age failure shows raw head -3 stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'AGE-SECRET-KEY-x');
  const { calls, runner } = makeRunner({
    age: () => ({ code: 1, stderr: 'err1\nerr2\nerr3\nerr4\n' }),
  });
  ctx.runner = runner;
  const r = await testRestore(ctx, { backup: bak, key });
  // 4f2724a:dns/scripts/system/restore-test.sh:38 — `age -d -i <key> -o <outer> <bak>`, head -3 raw
  assert.deepEqual(calls[0]?.argv.slice(0, 3), ['age', '-d', '-i']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.deepEqual(r, {
    kind: 'early',
    lines: [
      `FAIL decrypt: age could not decrypt ${bak}`,
      'err1',
      'err2',
      'err3',
    ],
  });
});

void test('testRestore outer extract failure', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  const { runner } = makeRunner({
    tar: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  assert.deepEqual(await testRestore(ctx, { backup: bak, key }), {
    kind: 'early',
    lines: ['FAIL extract: outer archive is not a readable tar'],
  });
});

void test('checkRestoreTree full pass', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root');
  const rootfs = join(dir, 'rt-rootfs');
  makeBackupFixture(root, rootfs);
  const { runner } = makeRunner({});
  const t = await checkRestoreTree(root, rootfs, runner);
  assert.equal(t.pass, 25);
  assert.equal(t.fail, 0);
  assert.equal(t.items.length, 42);
  assert.deepEqual(t.items.slice(0, 5), [
    { kind: 'pass', label: 'files.tgz' },
    { kind: 'pass', label: 'teleporter zip (1 found)' },
    { kind: 'pass', label: 'etc/' },
    { kind: 'pass', label: 'opt/' },
    { kind: 'pass', label: 'srv/' },
  ]);
  assert.deepEqual(t.items.at(-1), {
    kind: 'info',
    label: 'srv/profile/',
    note: 'present',
  });
});

void test('checkRestoreTree missing consumer item', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root2');
  const rootfs = join(dir, 'rt-rootfs2');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(rootfs, 'etc/resolv.conf'));
  const { runner } = makeRunner({});
  const t = await checkRestoreTree(root, rootfs, runner);
  assert.equal(t.fail, 1);
  assert.equal(t.pass, 24);
  assert.deepEqual(
    t.items.find((i) => i.kind === 'fail'),
    {
      kind: 'fail',
      label: 'etc/resolv.conf',
      note: 'manual/05-recovery.md:73',
    },
  );
});

void test('checkRestoreTree empty dirs', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root3');
  const rootfs = join(dir, 'rt-rootfs3');
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  const { runner } = makeRunner({});
  const t = await checkRestoreTree(root, rootfs, runner);
  assert.equal(t.pass, 0);
  assert.equal(t.fail, 24);
  // 4f2724a:dns/scripts/system/restore-test.sh:49-61 — both outer checks FAIL on an empty root
  assert.deepEqual(t.items.filter((i) => i.kind === 'fail').slice(0, 2), [
    { kind: 'fail', label: 'files.tgz', note: 'manual/05-recovery.md:40' },
    {
      kind: 'fail',
      label: 'teleporter zip',
      note: '04-operations-and-deploy.md:139',
    },
  ]);
  // absent INFO items carry their note
  assert.deepEqual(
    t.items.find((i) => i.label === 'etc/dnsdist/tls/'),
    {
      kind: 'info',
      label: 'etc/dnsdist/tls/',
      note: 'absent (recreated by core/system/sync-dnsdist-cert.ts:37)',
    },
  );
  assert.deepEqual(t.items.at(-1), {
    kind: 'info',
    label: 'srv/profile/',
    note: 'absent (covered by srv/ check)',
  });
});

void test('checkRestoreTree state/data.sqlite absent → INFO', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root4');
  const rootfs = join(dir, 'rt-rootfs4');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(root, 'state', 'data.sqlite'));
  const { runner } = makeRunner({});
  const t = await checkRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'info',
      label: 'state/data.sqlite',
      note: 'absent (backup predates the store snapshot)',
    },
  );
});

void test('checkRestoreTree state/data.sqlite garbage → FAIL', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root5');
  const rootfs = join(dir, 'rt-rootfs5');
  makeBackupFixture(root, rootfs);
  writeFileSync(join(root, 'state', 'data.sqlite'), 'not a sqlite file');
  const { runner } = makeRunner({});
  const t = await checkRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'fail',
      label: 'state/data.sqlite',
      note: 'core/store/db.ts STORE_SCHEMA',
    },
  );
});

void test('testRestore happy path → report', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  // untar the fixture into the workdir's root/ and rootfs/ — the fake
  // tar handler knows the -C destination from argv
  const { runner } = makeRunner({
    tar: (argv) => {
      if (argv[1] === 'xf' && argv[3] === '-C') {
        makeBackupFixture(argv[4] ?? '', join(argv[4] ?? '', '../rootfs'));
      }
      return {};
    },
  });
  ctx.runner = runner;
  const r = await testRestore(ctx, { backup: bak, key });
  assert.equal(r.kind, 'report');
  // assert.equal narrowed r to the report variant
  assert.equal(r.fail, 0);
  assert.ok(r.items.some((i) => i.kind === 'pass' && i.label === 'files.tgz'));
});
