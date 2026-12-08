// Tests for core/system/restore.ts — typed outcomes; the arg
// parsing and rendered text pins live in
// tests/commands/system/restore-test.test.ts.

import assert from 'node:assert/strict';
import {
  mkdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import {
  testBackupRestore,
  verifyRestoreTree,
} from '../../../core/system/restore.ts';
import {
  FIXTURE_NOW,
  makeBackupFixture,
  makeCtx,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('testBackupRestore decrypt failures → early lines', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const zip = join(dir, 'b.zip');
  writeFileSync(zip, 'x');
  assert.deepEqual(await testBackupRestore(ctx, { backup: zip }), {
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
    assert.deepEqual(await testBackupRestore(ctx, opts), {
      kind: 'early',
      lines: ['FAIL decrypt: .age backup needs --key <identity-file>'],
    });
  }
});

void test('testBackupRestore gpg failure filters stderr', async () => {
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
  ctx.dependencies.runner = runner;
  const r = await testBackupRestore(ctx, { backup: bak });
  // `gpg -d -o <outer> <bak>`; the err filter is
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

void test('testBackupRestore age failure shows raw head -3 stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'AGE-SECRET-KEY-x');
  const { calls, runner } = makeRunner({
    age: () => ({ code: 1, stderr: 'err1\nerr2\nerr3\nerr4\n' }),
  });
  ctx.dependencies.runner = runner;
  const r = await testBackupRestore(ctx, { backup: bak, key });
  // `age -d -i <key> -o <outer> <bak>`, head -3 raw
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

void test('testBackupRestore unsafe outer member names → early, no extract', async () => {
  for (const stdout of [
    'state/\n../escape\nfiles.tgz\n',
    'state/\n/etc/passwd\nfiles.tgz\n',
  ]) {
    const { ctx, dir } = makeCtx({}, NOW);
    const bak = join(dir, 'b.tgz.age');
    const key = join(dir, 'key.txt');
    writeFileSync(bak, 'x');
    writeFileSync(key, 'k');
    // `tar tf` lists member names one per line — this archive
    // carries a name that would escape the extract root
    const { calls, runner } = makeRunner({
      tar: (argv) => (argv[1] === 'tf' ? { stdout } : {}),
    });
    ctx.dependencies.runner = runner;
    assert.deepEqual(await testBackupRestore(ctx, { backup: bak, key }), {
      kind: 'early',
      lines: ['FAIL extract: outer archive has unsafe member names'],
    });
    assert.ok(calls.every((c) => !(c.argv[0] === 'tar' && c.argv[1] === 'xf')));
  }
});

void test('testBackupRestore outer extract failure', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  const { runner } = makeRunner({
    tar: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await testBackupRestore(ctx, { backup: bak, key }), {
    kind: 'early',
    lines: ['FAIL extract: outer archive is not a readable tar'],
  });
});

void test('verifyRestoreTree full pass', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root');
  const rootfs = join(dir, 'rt-rootfs');
  makeBackupFixture(root, rootfs);
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.equal(t.pass, 21);
  assert.equal(t.fail, 0);
  assert.equal(t.items.length, 38);
  assert.deepEqual(t.items.slice(0, 4), [
    { kind: 'pass', label: 'files.tgz' },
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

void test('verifyRestoreTree missing consumer item', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root2');
  const rootfs = join(dir, 'rt-rootfs2');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(rootfs, 'etc/resolv.conf'));
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.equal(t.fail, 1);
  assert.equal(t.pass, 20);
  assert.deepEqual(
    t.items.find((i) => i.kind === 'fail'),
    {
      kind: 'fail',
      label: 'etc/resolv.conf',
      note: 'manual/05-recovery.md:71',
    },
  );
});

void test('verifyRestoreTree empty dirs', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root3');
  const rootfs = join(dir, 'rt-rootfs3');
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.equal(t.pass, 0);
  assert.equal(t.fail, 20);
  // the files.tgz check FAILs on an empty root
  assert.deepEqual(t.items.filter((i) => i.kind === 'fail').slice(0, 2), [
    { kind: 'fail', label: 'files.tgz', note: 'manual/05-recovery.md:42' },
    { kind: 'fail', label: 'etc/', note: 'manual/05-recovery.md:59' },
  ]);
  // absent INFO items carry their note
  assert.deepEqual(
    t.items.find((i) => i.label === 'etc/dnsdist/tls/'),
    {
      kind: 'info',
      label: 'etc/dnsdist/tls/',
      note: 'absent (recreated by core/dnsdist/dnsdist.ts:54)',
    },
  );
  assert.deepEqual(t.items.at(-1), {
    kind: 'info',
    label: 'srv/profile/',
    note: 'absent (covered by srv/ check)',
  });
});

void test('verifyRestoreTree unsafe files.tgz member → FAIL, no extract', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-unsafe-root');
  const rootfs = join(dir, 'rt-unsafe-rootfs');
  makeBackupFixture(root, rootfs);
  rmSync(rootfs, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  // `tar tzf` lists member names one per line — a '..' member flags
  // the archive and the xzf extract is skipped, so the tree checks
  // all fail like the symlinked-files.tgz case
  const { calls, runner } = makeRunner({
    tar: (argv) =>
      argv[1] === 'tzf' ? { stdout: 'etc/\n../../escape\n' } : {},
  });
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'files.tgz'),
    {
      kind: 'fail',
      label: 'files.tgz',
      note: 'unsafe member name in archive',
    },
  );
  assert.ok(calls.every((c) => !(c.argv[0] === 'tar' && c.argv[1] === 'xzf')));
});

void test('verifyRestoreTree state/data.sqlite absent → INFO', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root4');
  const rootfs = join(dir, 'rt-rootfs4');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(root, 'state', 'data.sqlite'));
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'info',
      label: 'state/data.sqlite',
      note: 'absent (backup predates the store snapshot)',
    },
  );
});

void test('verifyRestoreTree state/data.sqlite garbage → FAIL', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root5');
  const rootfs = join(dir, 'rt-rootfs5');
  makeBackupFixture(root, rootfs);
  writeFileSync(join(root, 'state', 'data.sqlite'), 'not a sqlite file');
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'fail',
      label: 'state/data.sqlite',
      note: 'core/store/schema.ts STORE_SCHEMA',
    },
  );
});

void test('verifyRestoreTree state/data.sqlite pre-split → FAIL', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root5b');
  const rootfs = join(dir, 'rt-rootfs5b');
  makeBackupFixture(root, rootfs);
  // a store written before the account/user split: users keyed on the
  // bare user name, acct a plain column — openStore refuses it, so
  // restore-test fails it too
  const db = new DatabaseSync(join(root, 'state', 'data.sqlite'));
  db.exec(
    'DROP TABLE users; CREATE TABLE users (user TEXT PRIMARY KEY, acct TEXT NOT NULL)',
  );
  db.close();
  const { runner } = makeRunner({});
  const t = await verifyRestoreTree(root, rootfs, runner);
  assert.deepEqual(
    t.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'fail',
      label: 'state/data.sqlite',
      note: 'pre-split store layout',
    },
  );
});

void test('verifyRestoreTree symlinked paths are not followed', async () => {
  const { dir } = makeCtx({}, NOW);
  const { runner } = makeRunner({});

  // rootfs/etc itself is a symlink → the needDir item FAILs;
  // a real sibling dir still passes
  const root1 = join(dir, 'rt-sym1-root');
  const rootfs1 = join(dir, 'rt-sym1-rootfs');
  makeBackupFixture(root1, rootfs1);
  rmSync(join(rootfs1, 'etc'), { recursive: true });
  symlinkSync('opt', join(rootfs1, 'etc'));
  const t1 = await verifyRestoreTree(root1, rootfs1, runner);
  assert.deepEqual(
    t1.items.find((i) => i.label === 'etc/'),
    {
      kind: 'fail',
      label: 'etc/',
      note: 'symlinked path in archive',
    },
  );
  assert.deepEqual(
    t1.items.find((i) => i.label === 'opt/'),
    {
      kind: 'pass',
      label: 'opt/',
    },
  );

  // root/state is a symlink → the sqlite check FAILs the same way
  const root2 = join(dir, 'rt-sym2-root');
  const rootfs2 = join(dir, 'rt-sym2-rootfs');
  makeBackupFixture(root2, rootfs2);
  rmSync(join(root2, 'state'), { recursive: true });
  symlinkSync('rootfs', join(root2, 'state'));
  const t2 = await verifyRestoreTree(root2, rootfs2, runner);
  assert.deepEqual(
    t2.items.find((i) => i.label === 'state/data.sqlite'),
    {
      kind: 'fail',
      label: 'state/data.sqlite',
      note: 'symlinked path in archive',
    },
  );

  // a symlink inside a real dir → the infoPath item reports
  // 'symlinked (not followed)' instead of present/absent
  const root3 = join(dir, 'rt-sym3-root');
  const rootfs3 = join(dir, 'rt-sym3-rootfs');
  makeBackupFixture(root3, rootfs3);
  rmSync(join(rootfs3, 'etc', 'ssh'), { recursive: true });
  symlinkSync(join(rootfs3, 'opt'), join(rootfs3, 'etc', 'ssh'));
  const t3 = await verifyRestoreTree(root3, rootfs3, runner);
  assert.deepEqual(
    t3.items.find((i) => i.label === 'etc/ssh/'),
    {
      kind: 'info',
      label: 'etc/ssh/',
      note: 'symlinked (not followed)',
    },
  );

  // a symlink at the cert walk root (or an unchecked ancestor) is
  // flagged too — readdirSync would otherwise follow it onto the host
  const root4 = join(dir, 'rt-sym4-root');
  const rootfs4 = join(dir, 'rt-sym4-rootfs');
  makeBackupFixture(root4, rootfs4);
  rmSync(join(rootfs4, 'var/lib/caddy/.local/share/caddy/certificates'), {
    recursive: true,
  });
  mkdirSync(join(rootfs4, 'elsewhere/ca1/leaf1'), { recursive: true });
  symlinkSync(
    join(rootfs4, 'elsewhere'),
    join(rootfs4, 'var/lib/caddy/.local/share/caddy/certificates'),
  );
  const t4 = await verifyRestoreTree(root4, rootfs4, runner);
  assert.deepEqual(
    t4.items.find((i) => i.label === 'caddy wildcard certs'),
    {
      kind: 'fail',
      label: 'caddy wildcard certs',
      note: 'symlinked path in archive',
    },
  );
});

void test('testBackupRestore happy path → report', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  // untar the fixture into the workdir's root/ and rootfs/ — the fake
  // tar handler knows the -C destination from argv; `tar tf` returns
  // the outer archive's member list, one name per line like real tar
  const { runner } = makeRunner({
    tar: (argv) => {
      if (argv[1] === 'tf') {
        return { stdout: 'state/\nstate/data.sqlite\nfiles.tgz\n' };
      }
      if (argv[1] === 'xf' && argv[3] === '-C') {
        makeBackupFixture(argv[4] ?? '', join(argv[4] ?? '', '../rootfs'));
      }
      return {};
    },
  });
  ctx.dependencies.runner = runner;
  const r = await testBackupRestore(ctx, { backup: bak, key });
  assert.equal(r.kind, 'report');
  // assert.equal narrowed r to the report variant
  assert.equal(r.fail, 0);
  assert.ok(r.items.some((i) => i.kind === 'pass' && i.label === 'files.tgz'));
});
