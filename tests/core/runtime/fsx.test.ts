// Tests for core/runtime/fsx.ts — the bash [ -f ] / [ -r ] / tolerant-read
// helpers, atomicWrite (mktemp+chmod+mv parity,
// public-stats.sh:23-26 / update-check.sh:19-21) and rmForce (rm -f
// parity, trim-caddy-log.sh:11 / public-stats.sh:10).
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  atomicWrite,
  isFile,
  isReadableFile,
  mtimeSec,
  readIfExists,
  rmForce,
} from '../../../core/runtime/fsx.ts';
import { makeCtx } from '../../helpers.ts';

void test('atomicWrite: content, mode, same-dir rename, no temp left', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-fsx-'));
  const target = join(dir, 'stats.json');
  writeFileSync(target, 'old');
  atomicWrite(target, '{"a":1}\n', 0o644);
  assert.equal(readFileSync(target, 'utf8'), '{"a":1}\n');
  assert.equal(statSync(target).mode & 0o777, 0o644);
  // temp file lived in the same dir and is gone after rename
  assert.deepEqual(readdirSync(dir), ['stats.json']);
  // overwrite keeps working
  atomicWrite(target, 'x', 0o600);
  assert.equal(readFileSync(target, 'utf8'), 'x');
  assert.equal(statSync(target).mode & 0o777, 0o600);
});

void test('atomicWrite: missing parent → throws, nothing created', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-fsx-'));
  assert.throws(() => {
    atomicWrite(join(dir, 'nope', 'f'), 'x', 0o644);
  });
  assert.equal(existsSync(join(dir, 'nope')), false);
});

void test('rmForce: missing path is silent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-fsx-'));
  assert.equal(rmForce(join(dir, 'absent')), null);
});

void test('rmForce: file and symlink are unlinked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-fsx-'));
  const f = join(dir, 'f.log');
  writeFileSync(f, 'x');
  assert.equal(rmForce(f), null);
  assert.equal(existsSync(f), false);
  // symlink → dir must be removed as a link, not reported "Is a directory"
  const sub = join(dir, 'sub');
  mkdirSync(sub);
  const link = join(dir, 'link');
  symlinkSync(sub, link);
  assert.equal(rmForce(link), null);
  assert.equal(existsSync(link), false);
  assert.equal(existsSync(sub), true);
});

void test('rmForce: directory fails like rm without -r', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-fsx-'));
  const sub = join(dir, 'd');
  mkdirSync(sub);
  assert.equal(rmForce(sub), 'Is a directory');
  assert.equal(existsSync(sub), true);
});

void test('fsx helpers', () => {
  const { dir } = makeCtx({});
  const f = join(dir, 'file.txt');
  writeFileSync(f, 'x\n');
  const missing = join(dir, 'missing');
  assert.equal(isFile(f), true);
  assert.equal(isFile(missing), false);
  assert.equal(isReadableFile(f), true);
  assert.equal(isReadableFile(missing), false);
  assert.equal(readIfExists(f), 'x\n');
  assert.equal(readIfExists(missing), null);
  // a directory is not a regular file ([ -f ] parity)
  assert.equal(isFile(dir), false);
});

void test('mtimeSec seconds and 0 on missing', () => {
  const { dir } = makeCtx({});
  const f = join(dir, 'f');
  writeFileSync(f, 'x');
  const mt = mtimeSec(f);
  assert.ok(mt > 0 && mt <= Math.floor(Date.now() / 1000));
  assert.equal(mtimeSec(join(dir, 'missing')), 0);
});
