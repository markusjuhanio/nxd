// Tests for core/cdb/bundle.ts — the versioned publisher: staging,
// MANIFEST, read-back verification, atomic `current` flip, retention
// of the newest three versions, crash cleanup and failure safety
// (a failed build never replaces the live bundle).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { type BundleFile, publishBundle } from '../../../core/cdb/bundle.ts';
import { type CdbEntry, writeCdbImageStream } from '../../../core/cdb/write.ts';
import {
  deadPid,
  installHandler,
  makeCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

// a tmp build copy of a one-record cdb; the publisher consumes it
const buildCdbFile = (
  dir: string,
  name: string,
  key: string,
  value: string,
): { entry: CdbEntry; file: BundleFile } => {
  const path = join(dir, name);
  const entry = { key: Buffer.from(key), value: Buffer.from(value) };
  writeCdbImageStream(path, [entry]);
  return { entry, file: { name, path } };
};

const ctxWithRunner = () => {
  const { ctx, dir } = makeCtx();
  ctx.dependencies.runner = makeRunner({
    [programPaths.install]: installHandler,
  }).runner;
  return { ctx, dir };
};

const versions = (ctx: { bundleDir: string }): number[] =>
  readdirSync(ctx.bundleDir)
    .map((n) => /^v(\d+)$/.exec(n)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);

void test('first publish lands v1: files, MANIFEST, current flip', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const u = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const r = await publishBundle(
    ctx,
    [u.file],
    [{ name: 'users.cdb', records: 1, samples: [u.entry] }],
  );
  assert.deepEqual(r, { status: 'published', version: 1 });
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  const v1 = join(ctx.bundleDir, 'v1');
  const manifest = readFileSync(join(v1, 'MANIFEST'), 'utf8');
  assert.equal(
    manifest,
    `version 1\n${sha256(join(v1, 'users.cdb'))}  users.cdb\n`,
  );
  // the publisher consumed the build copy
  assert.equal(existsSync(u.file.path), false);
});

void test('identical inputs are `unchanged` — no new version', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const first = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  await publishBundle(
    ctx,
    [first.file],
    [{ name: 'users.cdb', records: 1, samples: [first.entry] }],
  );
  const same = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const r = await publishBundle(
    ctx,
    [same.file],
    [{ name: 'users.cdb', records: 1, samples: [same.entry] }],
  );
  assert.deepEqual(r, { status: 'unchanged', version: 1 });
  assert.deepEqual(versions(ctx), [1]);
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
});

void test('changed input lands the next version and flips current', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const a = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  await publishBundle(
    ctx,
    [a.file],
    [{ name: 'users.cdb', records: 1, samples: [a.entry] }],
  );
  const b = buildCdbFile(tmp, 'users.cdb', '/dns-b', 'u2');
  const r = await publishBundle(
    ctx,
    [b.file],
    [{ name: 'users.cdb', records: 1, samples: [b.entry] }],
  );
  assert.deepEqual(r, { status: 'published', version: 2 });
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v2');
  const manifest = readFileSync(
    join(ctx.bundleDir, 'current', 'MANIFEST'),
    'utf8',
  );
  assert.equal(
    manifest,
    `version 2\n${sha256(join(ctx.bundleDir, 'v2', 'users.cdb'))}  users.cdb\n`,
  );
});

void test('a partial refresh carries the sibling file over', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const u = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const b = buildCdbFile(tmp, 'blocklist.cdb', 'x', 'y');
  await publishBundle(
    ctx,
    [u.file, b.file],
    [
      { name: 'users.cdb', records: 1, samples: [u.entry] },
      { name: 'blocklist.cdb', records: 1, samples: [b.entry] },
    ],
  );
  const u2 = buildCdbFile(tmp, 'users.cdb', '/dns-b', 'u2');
  const r = await publishBundle(
    ctx,
    [u2.file],
    [{ name: 'users.cdb', records: 1, samples: [u2.entry] }],
  );
  assert.equal(r.version, 2);
  // blocklist.cdb was hard-linked into v2 — same inode, same bytes
  const oldB = join(ctx.bundleDir, 'v1', 'blocklist.cdb');
  const newB = join(ctx.bundleDir, 'current', 'blocklist.cdb');
  assert.equal(statSync(newB).ino, statSync(oldB).ino);
  const manifest = readFileSync(
    join(ctx.bundleDir, 'current', 'MANIFEST'),
    'utf8',
  );
  assert.equal(
    manifest,
    'version 2\n' +
      `${sha256(newB)}  blocklist.cdb\n` +
      `${sha256(join(ctx.bundleDir, 'current', 'users.cdb'))}  users.cdb\n`,
  );
});

void test('only the newest three versions survive', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  for (let i = 0; i < 5; i++) {
    const f = buildCdbFile(tmp, 'users.cdb', `/dns-${i}`, 'u');

    await publishBundle(
      ctx,
      [f.file],
      [{ name: 'users.cdb', records: 1, samples: [f.entry] }],
    );
  }
  assert.deepEqual(versions(ctx), [3, 4, 5]);
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v5');
});

void test('a failed verify never replaces the live version', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const good = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  await publishBundle(
    ctx,
    [good.file],
    [{ name: 'users.cdb', records: 1, samples: [good.entry] }],
  );
  // a probe claiming the wrong record count must fail the publish
  const next = buildCdbFile(tmp, 'users.cdb', '/dns-b', 'u2');
  await assert.rejects(
    publishBundle(
      ctx,
      [next.file],
      [{ name: 'users.cdb', records: 9, samples: [next.entry] }],
    ),
    /bundle verify failed: users\.cdb has 1 records, expected 9/,
  );
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  assert.deepEqual(versions(ctx), [1]);
  // staging swept — no .build-* leftovers, build copy still consumed
  assert.equal(
    readdirSync(ctx.bundleDir).some((n) => n.startsWith('.build-')),
    false,
  );
});

void test('a non-cdb file fails verification, current untouched', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const path = join(tmp, 'users.cdb');
  writeFileSync(path, 'not a cdb');
  await assert.rejects(
    publishBundle(
      ctx,
      [{ name: 'users.cdb', path }],
      [{ name: 'users.cdb', records: 0, samples: [] }],
    ),
    /cdb: file too small/,
  );
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
});

void test('missing current (no MANIFEST) still lands a version above existing dirs', async () => {
  const { ctx, dir } = ctxWithRunner();
  mkdirSync(join(ctx.bundleDir, 'v7'), { recursive: true });
  const tmp = mkdtempSync(join(dir, 'build-'));
  const f = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const r = await publishBundle(
    ctx,
    [f.file],
    [{ name: 'users.cdb', records: 1, samples: [f.entry] }],
  );
  // v7 has no manifest → next version is v8, never a reuse
  assert.equal(r.version, 8);
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v8');
});

void test('stale .build-* dirs are swept before a publish', async () => {
  const { ctx, dir } = ctxWithRunner();
  mkdirSync(join(ctx.bundleDir, '.build-stale'), { recursive: true });
  const tmp = mkdtempSync(join(dir, 'build-'));
  const f = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  await publishBundle(
    ctx,
    [f.file],
    [{ name: 'users.cdb', records: 1, samples: [f.entry] }],
  );
  assert.equal(
    readdirSync(ctx.bundleDir).some((n) => n.startsWith('.build-')),
    false,
  );
  assert.ok(lstatSync(join(ctx.bundleDir, 'current')).isSymbolicLink());
});

// 4e S2 — a carried member's MANIFEST sha is re-hashed off the staged
// copy, not trusted from the old MANIFEST: a `current` file that
// changed between publishes must get its new sha recorded
void test('a carried file is re-hashed for the new MANIFEST', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const u = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const b = buildCdbFile(tmp, 'blocklist.cdb', 'x', 'y');
  await publishBundle(
    ctx,
    [u.file, b.file],
    [
      { name: 'users.cdb', records: 1, samples: [u.entry] },
      { name: 'blocklist.cdb', records: 1, samples: [b.entry] },
    ],
  );
  const oldSha = sha256(join(ctx.bundleDir, 'v1', 'blocklist.cdb'));
  // the live file changes under `current` — a valid cdb, or the
  // publisher's verify would reject it
  const b2 = buildCdbFile(tmp, 'blocklist-new.cdb', 'x2', 'y2');
  copyFileSync(b2.file.path, join(ctx.bundleDir, 'current', 'blocklist.cdb'));
  const u2 = buildCdbFile(tmp, 'users.cdb', '/dns-b', 'u2');
  const r = await publishBundle(
    ctx,
    [u2.file],
    [{ name: 'users.cdb', records: 1, samples: [u2.entry] }],
  );
  assert.equal(r.version, 2);
  const staged = join(ctx.bundleDir, 'v2', 'blocklist.cdb');
  const manifest = readFileSync(join(ctx.bundleDir, 'v2', 'MANIFEST'), 'utf8');
  assert.ok(manifest.includes(`${sha256(staged)}  blocklist.cdb\n`));
  assert.ok(!manifest.includes(`${oldSha}  blocklist.cdb\n`));
});

// a MANIFEST member name with a path separator (`../evil.cdb`) makes
// the whole manifest read as absent — nothing is linked from outside
// bundleDir and only the supplied names land in the new MANIFEST
void test('a traversal member name in MANIFEST is not carried over', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  // seed a v1 whose MANIFEST lists a member outside the member-name
  // charset — readManifest must reject the whole manifest
  const v1 = join(ctx.bundleDir, 'v1');
  mkdirSync(v1, { recursive: true });
  const b = buildCdbFile(tmp, 'blocklist.cdb', 'x', 'y');
  copyFileSync(b.file.path, join(v1, 'blocklist.cdb'));
  writeFileSync(
    join(v1, 'MANIFEST'),
    'version 1\n' +
      `${'a'.repeat(64)}  blocklist.cdb\n` +
      `${'b'.repeat(64)}  ../evil.cdb\n`,
  );
  symlinkSync('v1', join(ctx.bundleDir, 'current'));
  // a sentinel outside any version dir — a traversal carry would try
  // to link <bundleDir>/current/../evil.cdb = <bundleDir>/evil.cdb
  writeFileSync(join(ctx.bundleDir, 'evil.cdb'), 'sentinel');
  const u = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const r = await publishBundle(
    ctx,
    [u.file],
    [{ name: 'users.cdb', records: 1, samples: [u.entry] }],
  );
  assert.equal(r.version, 2);
  const v2 = join(ctx.bundleDir, 'v2');
  const manifest = readFileSync(join(v2, 'MANIFEST'), 'utf8');
  assert.equal(
    manifest,
    `version 2\n${sha256(join(v2, 'users.cdb'))}  users.cdb\n`,
  );
  // nothing was linked from outside: v2 holds only the supplied member
  assert.deepEqual(readdirSync(v2).sort(), ['MANIFEST', 'users.cdb']);
  assert.equal(
    readFileSync(join(ctx.bundleDir, 'evil.cdb'), 'utf8'),
    'sentinel',
  );
});

// 4e S2 — the .publish.lock serializes concurrent publishes: the
// loser's own pid reads as a live holder, it waits, then proceeds
// after the winner's release
void test('two concurrent publishes serialize and both land', async () => {
  const { ctx, dir } = ctxWithRunner();
  const tmp = mkdtempSync(join(dir, 'build-'));
  const a = buildCdbFile(tmp, 'users-a.cdb', '/dns-a', 'u');
  const b = buildCdbFile(tmp, 'users-b.cdb', '/dns-b', 'u2');
  const probe = (e: { entry: CdbEntry }) => [
    { name: 'users.cdb', records: 1, samples: [e.entry] },
  ];
  const [ra, rb] = await Promise.all([
    publishBundle(ctx, [{ name: 'users.cdb', path: a.file.path }], probe(a)),
    publishBundle(ctx, [{ name: 'users.cdb', path: b.file.path }], probe(b)),
  ]);
  assert.deepEqual([ra.version, rb.version].sort(), [1, 2]);
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v2');
  assert.equal(existsSync(join(ctx.bundleDir, '.publish.lock')), false);
});

// 4e S2 — a lock file left by a dead process does not block a publish
void test('a .publish.lock left by a dead process is reclaimed', async () => {
  const { ctx, dir } = ctxWithRunner();
  mkdirSync(ctx.bundleDir, { recursive: true });
  writeFileSync(join(ctx.bundleDir, '.publish.lock'), `${deadPid()}\n`);
  const tmp = mkdtempSync(join(dir, 'build-'));
  const f = buildCdbFile(tmp, 'users.cdb', '/dns-a', 'u');
  const r = await publishBundle(
    ctx,
    [f.file],
    [{ name: 'users.cdb', records: 1, samples: [f.entry] }],
  );
  assert.equal(r.version, 1);
  assert.equal(existsSync(join(ctx.bundleDir, '.publish.lock')), false);
});
