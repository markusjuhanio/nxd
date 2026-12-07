// Tests for core/cdb/read.ts + write.ts — the reader verifies images
// from both writers (buildCdbImage in memory, writeCdbImageStream on disk) and
// rejects corruption. Byte-equality between the two writers is the
// fixture↔generator contract (cdb-fixture must produce what the
// generator produces).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  iterateCdbRecords,
  lookupCdbValue,
  parseCdbImage,
  readCdbRecordCount,
} from '../../../core/cdb/read.ts';
import {
  buildCdbImage,
  type CdbEntry,
  hashCdbKey,
  writeCdbImageStream,
} from '../../../core/cdb/write.ts';

const ENTRIES: CdbEntry[] = [
  { key: Buffer.from('/dns-abc'), value: Buffer.from('v1') },
  {
    key: Buffer.from([
      7, 0x65, 0x78, 0x61, 0x6d, 0x70, 0x6c, 0x65, 3, 0x63, 0x6f, 0x6d, 0,
    ]),
    value: Buffer.from([1, 2]),
  },
  { key: Buffer.from('sni.example.com'), value: Buffer.alloc(0) },
];

void test('lookupCdbValue hits every written key, misses strangers', () => {
  const cdb = parseCdbImage(buildCdbImage(ENTRIES));
  for (const e of ENTRIES) {
    assert.deepEqual(lookupCdbValue(cdb, e.key), e.value);
  }
  assert.equal(lookupCdbValue(cdb, Buffer.from('nope')), null);
});

void test('iterateCdbRecords walks the record area in write order', () => {
  const cdb = parseCdbImage(buildCdbImage(ENTRIES));
  const got = [...iterateCdbRecords(cdb)];
  assert.equal(got.length, ENTRIES.length);
  assert.deepEqual(got[0]?.key, ENTRIES[0].key);
  assert.deepEqual(got[2]?.key, ENTRIES[2].key);
});

void test('writeCdbImageStream output is byte-identical to buildCdbImage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    const entries: CdbEntry[] = Array.from({ length: 3000 }, (_, i) => ({
      key: Buffer.from(`key-${i}-${'x'.repeat(i % 40)}`),
      value: Buffer.from(`val-${i}`),
    }));
    writeCdbImageStream(path, entries);
    assert.deepEqual(readFileSync(path), buildCdbImage(entries));
    // …and the reader agrees: every key resolves, misses stay misses
    const cdb = parseCdbImage(readFileSync(path));
    assert.equal(
      lookupCdbValue(cdb, entries[2999].key)?.toString(),
      'val-2999',
    );
    assert.equal(lookupCdbValue(cdb, Buffer.from('absent')), null);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('readCdbRecordCount counts records from the header alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    writeCdbImageStream(path, ENTRIES);
    assert.equal(readCdbRecordCount(path), ENTRIES.length);
    // an empty cdb: every table is a len-1 empty slot → still 0
    const empty = join(dir, 'empty.cdb');
    writeCdbImageStream(empty, []);
    assert.equal(readCdbRecordCount(empty), 0);
    // missing / short / corrupt header → null, never a throw
    assert.equal(readCdbRecordCount(join(dir, 'nope.cdb')), null);
    const short = join(dir, 'short.cdb');
    writeFileSync(short, Buffer.alloc(100));
    assert.equal(readCdbRecordCount(short), null);
    const bad = join(dir, 'bad.cdb');
    const img = Buffer.from(buildCdbImage(ENTRIES));
    img.writeUInt32LE(0, 0); // table 0 position into the header
    writeFileSync(bad, img);
    assert.equal(readCdbRecordCount(bad), null);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('an empty cdb opens and reports zero records', () => {
  const cdb = parseCdbImage(buildCdbImage([]));
  assert.equal([...iterateCdbRecords(cdb)].length, 0);
  assert.equal(lookupCdbValue(cdb, Buffer.from('k')), null);
});

void test('parseCdbImage rejects small and corrupt images', () => {
  assert.throws(() => parseCdbImage(Buffer.alloc(100)), /file too small/);
  const img = buildCdbImage(ENTRIES);
  const bad = Buffer.from(img);
  bad.writeUInt32LE(0, 0); // table 0 position into the header
  assert.throws(() => parseCdbImage(bad), /bad table 0/);
});

void test('lookupCdbValue throws on a corrupt record pointer', () => {
  const img = Buffer.from(buildCdbImage(ENTRIES));
  const key = ENTRIES[0].key;
  const h = hashCdbKey(key);
  const { position, slotCount } = parseCdbImage(img).tables[h % 256];
  // the record sits in the slot carrying its hash — corrupt its pointer
  for (let j = 0; j < slotCount; j++) {
    if (img.readUInt32LE(position + j * 8) === h) {
      img.writeUInt32LE(img.length + 8, position + j * 8 + 4);
      break;
    }
  }
  const cdb = parseCdbImage(img);
  assert.throws(() => lookupCdbValue(cdb, key), /bad record pointer/);
});

void test('buildCdbImage rejects duplicate and empty keys', () => {
  assert.throws(() => buildCdbImage([...ENTRIES, ENTRIES[0]]), /duplicate key/);
  assert.throws(
    () => buildCdbImage([{ key: Buffer.alloc(0), value: Buffer.from('v') }]),
    /empty key/,
  );
});

void test('writeCdbImageStream rejects an empty key and cleans up', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    assert.throws(() => {
      writeCdbImageStream(path, [
        { key: Buffer.alloc(0), value: Buffer.from('v') },
      ]);
    }, /empty key/);
    // the tmp staging file went away with the throw
    assert.equal(readFileSyncSafe(path), null);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

const readFileSyncSafe = (path: string): Buffer | null => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};
