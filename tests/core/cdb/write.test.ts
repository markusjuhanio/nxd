// Tests for core/cdb/write.ts — the produced bytes are checked by an
// independent in-test reader implementing the cdb lookup from
// https://cdb.cr.yp.to/format.html (header pairs, record decode, hash
// probe). The dnsdist-side proof lives in server/dnsdist/test-cdb.conf
// run on mini (roadmap 2b A1).
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { buildCdbImage, writeCdbImage } from '../../../core/cdb/write.ts';
import { NxdError } from '../../../core/runtime/errors.ts';

const referenceHashCdbKey = (key: Uint8Array): number => {
  let h = 5381;
  for (const c of key) {
    h = (Math.imul(h, 33) ^ c) >>> 0;
  }
  return h;
};

// independent cdb lookup — first matching record wins, empty slot ends
// the probe; returns the value or null
const lookup = (image: Buffer, key: Uint8Array): Buffer | null => {
  const h = referenceHashCdbKey(key);
  const t = h % 256;
  const pos = image.readUInt32LE(t * 8);
  const len = image.readUInt32LE(t * 8 + 4);
  const start = (h >>> 8) % len;
  for (let j = 0; j < len; j++) {
    const o = pos + ((start + j) % len) * 8;
    const slotPos = image.readUInt32LE(o + 4);
    if (slotPos === 0) {
      return null;
    }
    if (image.readUInt32LE(o) !== h) {
      continue;
    }
    const klen = image.readUInt32LE(slotPos);
    const dlen = image.readUInt32LE(slotPos + 4);
    const recKey = image.subarray(slotPos + 8, slotPos + 8 + klen);
    if (Buffer.from(recKey).equals(Buffer.from(key))) {
      return image.subarray(slotPos + 8 + klen, slotPos + 8 + klen + dlen);
    }
  }
  return null;
};

const entry = (key: string, value: string) => ({
  key: Buffer.from(key, 'utf8'),
  value: Buffer.from(value, 'utf8'),
});

void test('entries round-trip through the independent lookup', () => {
  const entries = [
    entry('example.com', '192.0.2.10'),
    entry('ads.example.com', '192.0.2.20'),
    entry('deep.ads.example.com', '192.0.2.30'),
  ];
  const image = buildCdbImage(entries);
  for (const e of entries) {
    const got = lookup(image, e.key);
    assert.ok(got);
    assert.equal(got.toString('utf8'), e.value.toString('utf8'));
  }
  assert.equal(lookup(image, Buffer.from('none.example.org')), null);
});

void test('binary keys and values survive byte-exact', () => {
  const key = Buffer.from([0x03, 0x61, 0x64, 0x73, 0x07, 0x00, 0xff, 0x00]);
  const value = Buffer.from([0x00, 0xff, 0x80, 0x01]);
  const image = buildCdbImage([{ key, value }]);
  assert.deepEqual(lookup(image, key), value);
});

void test('many entries all resolve (probe placement at scale)', () => {
  const entries = Array.from({ length: 500 }, (_, i) =>
    entry(`host${i}.example.com`, `10.0.${Math.floor(i / 256)}.${i % 256}`),
  );
  const image = buildCdbImage(entries);
  for (const e of entries) {
    const got = lookup(image, e.key);
    assert.ok(got, `missing ${e.key.toString('utf8')}`);
    assert.equal(got.toString('utf8'), e.value.toString('utf8'));
  }
  assert.equal(lookup(image, Buffer.from('absent.example.com')), null);
});

void test('empty entry set builds a valid empty cdb', () => {
  const image = buildCdbImage([]);
  // 2048-byte header + 256 tables of one empty slot each
  assert.equal(image.length, 2048 + 256 * 8);
  assert.equal(lookup(image, Buffer.from('anything.example.com')), null);
});

void test('buildCdbImage is deterministic', () => {
  const entries = [entry('b.example.com', '2'), entry('a.example.com', '1')];
  assert.deepEqual(buildCdbImage(entries), buildCdbImage(entries));
});

void test('duplicate and empty keys are rejected', () => {
  assert.throws(
    () => buildCdbImage([entry('x.com', '1'), entry('x.com', '2')]),
    (err: unknown) => err instanceof NxdError && err.kind === 'invalid',
  );
  assert.throws(
    () => buildCdbImage([{ key: new Uint8Array(0), value: Buffer.from('v') }]),
    (err: unknown) => err instanceof NxdError && err.kind === 'invalid',
  );
});

void test('writeCdbImage writes the image atomically with the given mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdb-'));
  try {
    const path = join(dir, 'blocklist.cdb');
    const entries = [entry('example.com', '192.0.2.10')];
    writeCdbImage(path, entries);
    assert.deepEqual(readFileSync(path), buildCdbImage(entries));
    assert.equal(statSync(path).mode & 0o777, 0o644);
    assert.equal(
      readdirSync(dir).some((f) => f.includes('.blocklist.cdb.')),
      false,
      'no tmp file left behind',
    );
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
