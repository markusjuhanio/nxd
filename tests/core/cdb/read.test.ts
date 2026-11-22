// Tests for core/cdb/read.ts + write.ts — the reader verifies images
// from both writers (buildCdb in memory, writeCdbStream on disk) and
// rejects corruption. Byte-equality between the two writers is the
// fixture↔generator contract (cdb-fixture must produce what the
// generator produces).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  cdbLookup,
  cdbRecordCount,
  cdbRecords,
  openCdb,
} from '../../../core/cdb/read.ts';
import {
  buildCdb,
  type CdbEntry,
  hashKey,
  writeCdbStream,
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

void test('cdbLookup hits every written key, misses strangers', () => {
  const cdb = openCdb(buildCdb(ENTRIES));
  for (const e of ENTRIES) {
    assert.deepEqual(cdbLookup(cdb, e.key), e.value);
  }
  assert.equal(cdbLookup(cdb, Buffer.from('nope')), null);
});

void test('cdbRecords walks the record area in write order', () => {
  const cdb = openCdb(buildCdb(ENTRIES));
  const got = [...cdbRecords(cdb)];
  assert.equal(got.length, ENTRIES.length);
  assert.deepEqual(got[0]?.key, ENTRIES[0].key);
  assert.deepEqual(got[2]?.key, ENTRIES[2].key);
});

void test('writeCdbStream output is byte-identical to buildCdb', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    const entries: CdbEntry[] = Array.from({ length: 3000 }, (_, i) => ({
      key: Buffer.from(`key-${i}-${'x'.repeat(i % 40)}`),
      value: Buffer.from(`val-${i}`),
    }));
    writeCdbStream(path, entries);
    assert.deepEqual(readFileSync(path), buildCdb(entries));
    // …and the reader agrees: every key resolves, misses stay misses
    const cdb = openCdb(readFileSync(path));
    assert.equal(cdbLookup(cdb, entries[2999].key)?.toString(), 'val-2999');
    assert.equal(cdbLookup(cdb, Buffer.from('absent')), null);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('cdbRecordCount counts records from the header alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    writeCdbStream(path, ENTRIES);
    assert.equal(cdbRecordCount(path), ENTRIES.length);
    // an empty cdb: every table is a len-1 empty slot → still 0
    const empty = join(dir, 'empty.cdb');
    writeCdbStream(empty, []);
    assert.equal(cdbRecordCount(empty), 0);
    // missing / short / corrupt header → null, never a throw
    assert.equal(cdbRecordCount(join(dir, 'nope.cdb')), null);
    const short = join(dir, 'short.cdb');
    writeFileSync(short, Buffer.alloc(100));
    assert.equal(cdbRecordCount(short), null);
    const bad = join(dir, 'bad.cdb');
    const img = Buffer.from(buildCdb(ENTRIES));
    img.writeUInt32LE(0, 0); // table 0 position into the header
    writeFileSync(bad, img);
    assert.equal(cdbRecordCount(bad), null);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

void test('an empty cdb opens and reports zero records', () => {
  const cdb = openCdb(buildCdb([]));
  assert.equal([...cdbRecords(cdb)].length, 0);
  assert.equal(cdbLookup(cdb, Buffer.from('k')), null);
});

void test('openCdb rejects small and corrupt images', () => {
  assert.throws(() => openCdb(Buffer.alloc(100)), /file too small/);
  const img = buildCdb(ENTRIES);
  const bad = Buffer.from(img);
  bad.writeUInt32LE(0, 0); // table 0 position into the header
  assert.throws(() => openCdb(bad), /bad table 0/);
});

void test('cdbLookup throws on a corrupt record pointer', () => {
  const img = Buffer.from(buildCdb(ENTRIES));
  const key = ENTRIES[0].key;
  const h = hashKey(key);
  const { len, pos } = openCdb(img).tables[h % 256];
  // the record sits in the slot carrying its hash — corrupt its pointer
  for (let j = 0; j < len; j++) {
    if (img.readUInt32LE(pos + j * 8) === h) {
      img.writeUInt32LE(img.length + 8, pos + j * 8 + 4);
      break;
    }
  }
  const cdb = openCdb(img);
  assert.throws(() => cdbLookup(cdb, key), /bad record pointer/);
});

void test('buildCdb rejects duplicate and empty keys', () => {
  assert.throws(() => buildCdb([...ENTRIES, ENTRIES[0]]), /duplicate key/);
  assert.throws(
    () => buildCdb([{ key: Buffer.alloc(0), value: Buffer.from('v') }]),
    /empty key/,
  );
});

void test('writeCdbStream rejects an empty key and cleans up', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-cdbtest-'));
  try {
    const path = join(dir, 't.cdb');
    assert.throws(() => {
      writeCdbStream(path, [{ key: Buffer.alloc(0), value: Buffer.from('v') }]);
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
