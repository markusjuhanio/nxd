// Tests for commands/system/cdb-fixture.ts — each variant writes the
// expected blocklist.cdb state and bumps VERSION under a /tmp dir (the
// command's dir allowlist); bad variant/dir are usage errors. The
// dnsdist-side reload proof is the owner's mini test (roadmap 2b A1).
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/cdb-fixture.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { makeCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

const USAGE =
  'usage: cdb-fixture <dir-under-/tmp> <v1|v2|v1old|garbage|missing|empty>';

const tmpDir = (): string => mkdtempSync('/tmp/nxd-cdbfix-');

const run = async (dir: string, variant: string) => {
  const { ctx } = makeCtx();
  const { err, io, out } = makeIo();
  const code = await runMain(main, ctx, [dir, variant], io);
  return { code, err: stderrText(err), out: stdoutText(out) };
};

void test('v1 writes a cdb and the VERSION marker', async () => {
  const dir = tmpDir();
  try {
    const r = await run(dir, 'v1');
    assert.equal(r.code, 0);
    assert.equal(r.err, '');
    const cdb = join(dir, 'blocklist.cdb');
    assert.ok(existsSync(cdb));
    assert.ok(statSync(cdb).size > 2048);
    assert.equal(readFileSync(join(dir, 'VERSION'), 'utf8'), 'v1\n');
    assert.ok(r.out.includes('blocklist.cdb: v1\n'));
    assert.ok(r.out.includes('VERSION: v1\n'));
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('v2 produces different cdb bytes than v1', async () => {
  const dir = tmpDir();
  try {
    await run(dir, 'v1');
    const v1 = readFileSync(join(dir, 'blocklist.cdb'));
    const r = await run(dir, 'v2');
    assert.equal(r.code, 0);
    const v2 = readFileSync(join(dir, 'blocklist.cdb'));
    assert.notDeepEqual(v2, v1);
    assert.equal(readFileSync(join(dir, 'VERSION'), 'utf8'), 'v2\n');
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('v1old writes v1 content with an old mtime', async () => {
  const dir = tmpDir();
  try {
    const r = await run(dir, 'v1old');
    assert.equal(r.code, 0);
    const cdb = join(dir, 'blocklist.cdb');
    assert.ok(statSync(cdb).mtimeMs < Date.UTC(2021, 0, 1));
    // same content as a plain v1 write — only the mtime differs
    const dir2 = tmpDir();
    try {
      await run(dir2, 'v1');
      assert.deepEqual(
        readFileSync(cdb),
        readFileSync(join(dir2, 'blocklist.cdb')),
      );
    } finally {
      rmSync(dir2, { force: true, recursive: true });
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('garbage and empty write fixed-size non-cdb files', async () => {
  const dir = tmpDir();
  try {
    assert.equal((await run(dir, 'garbage')).code, 0);
    assert.equal(statSync(join(dir, 'blocklist.cdb')).size, 100);
    assert.equal((await run(dir, 'empty')).code, 0);
    const empty = readFileSync(join(dir, 'blocklist.cdb'));
    assert.equal(empty.length, 2048);
    assert.ok(empty.every((b) => b === 0));
    assert.equal(readFileSync(join(dir, 'VERSION'), 'utf8'), 'empty\n');
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('missing deletes blocklist.cdb but still bumps VERSION', async () => {
  const dir = tmpDir();
  try {
    await run(dir, 'v1');
    const r = await run(dir, 'missing');
    assert.equal(r.code, 0);
    assert.equal(existsSync(join(dir, 'blocklist.cdb')), false);
    assert.equal(readFileSync(join(dir, 'VERSION'), 'utf8'), 'missing\n');
    assert.ok(r.out.includes('blocklist.cdb: removed\n'));
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('a dir arg resolving outside /tmp is refused', async () => {
  const dir = tmpDir();
  try {
    // the symlink itself passes DIR_RE but realpaths to /etc → usage,
    // and nothing is written through it
    const link = join(dir, 'link');
    symlinkSync('/etc', link);
    const r1 = await run(link, 'v1');
    assert.equal(r1.code, 1);
    assert.equal(r1.err, `${USAGE}\n`);
    assert.equal(existsSync('/etc/blocklist.cdb'), false);
    // a missing tail under a symlinked ancestor resolves outside too
    const r2 = await run(join(link, 'sub'), 'v1');
    assert.equal(r2.code, 1);
    assert.equal(r2.err, `${USAGE}\n`);
    // a plain /tmp dir still writes
    const r3 = await run(dir, 'v1');
    assert.equal(r3.code, 0);
    assert.ok(existsSync(join(dir, 'blocklist.cdb')));
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('bad variant, bad dir and missing arg are usage errors', async () => {
  const dir = tmpDir();
  try {
    const bad1 = await run(dir, 'bogus');
    assert.equal(bad1.code, 1);
    assert.equal(bad1.err, `${USAGE}\n`);
    const bad2 = await run('/etc/nxd-cdbfix', 'v1');
    assert.equal(bad2.code, 1);
    assert.equal(bad2.err, `${USAGE}\n`);
    const bad3 = await run('/tmp/../etc', 'v1');
    assert.equal(bad3.code, 1);
    assert.equal(bad3.err, `${USAGE}\n`);
    const { ctx } = makeCtx();
    const { err: err4, io: io4 } = makeIo();
    assert.equal(await runMain(main, ctx, [dir], io4), 1);
    assert.equal(stderrText(err4), `${USAGE}\n`);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
