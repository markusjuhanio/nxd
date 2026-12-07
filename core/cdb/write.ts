// Build a constant cdb database image
// (https://cdb.cr.yp.to/format.html): a 2048-byte header of 256
// position/length pairs, sequential records, then 256 linear-probed
// hash tables. dnsdist reads these via newCDBKVStore (its cdb.cc wraps
// tinycdb). commands/system/cdb-fixture.ts and the bundle generator
// share this writer so their bytes can never disagree.
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { NxdError } from '../runtime/errors.ts';

export interface CdbEntry {
  key: Uint8Array;
  value: Uint8Array;
}

interface CdbRecordLayout {
  hash: number;
  key: Uint8Array;
  position: number;
  value: Uint8Array;
}

interface CdbHashSlot {
  hash: number;
  position: number;
}

const HEADER_SIZE = 2048;
const TABLES = 256;
// table length is twice the record count (~50% load) so every probe
// terminates at an empty slot; empty tables still get one slot — a
// zero-length table would make the reader's slot choice divide by zero
const SLOTS_PER_RECORD = 2;
const MIN_TABLE_SLOTS = 1;

// Exported for core/cdb/read.ts — the reader probes with the same hash.
export const hashCdbKey = (key: Uint8Array): number => {
  // cdb hash = ((hash << 5) + hash) ^ byte, seeded with 5381 — djb2-xor over raw key bytes
  let hash = 5381;
  for (const byte of key) {
    hash = (Math.imul(hash, 33) ^ byte) >>> 0;
  }
  return hash;
};

export const buildCdbImage = (entries: readonly CdbEntry[]): Buffer => {
  const seen = new Set<string>();
  let recordPosition = HEADER_SIZE;
  const records: CdbRecordLayout[] = entries.map((entry) => {
    if (entry.key.length === 0) {
      throw new NxdError('invalid', 'cdb: empty key');
    }
    const hex = Buffer.from(entry.key).toString('hex');
    if (seen.has(hex)) {
      throw new NxdError('invalid', `cdb: duplicate key ${hex}`);
    }
    seen.add(hex);
    const record: CdbRecordLayout = {
      hash: hashCdbKey(entry.key),
      key: entry.key,
      position: recordPosition,
      value: entry.value,
    };
    recordPosition += 8 + entry.key.length + entry.value.length;
    return record;
  });
  if (recordPosition > 0xffffffff) {
    throw new NxdError('limit', 'cdb: records exceed 4 GiB');
  }

  // size each table from its bucket count
  const bucketCounts = new Array<number>(TABLES).fill(0);
  for (const record of records) {
    bucketCounts[record.hash % TABLES] += 1;
  }
  const hashTables: CdbHashSlot[][] = Array.from(
    { length: TABLES },
    (_, tableIndex) =>
      Array.from(
        {
          length: Math.max(
            MIN_TABLE_SLOTS,
            bucketCounts[tableIndex] * SLOTS_PER_RECORD,
          ),
        },
        () => ({ hash: 0, position: 0 }),
      ),
  );

  // fill the tables by linear probing
  for (const record of records) {
    const tableSlots = hashTables[record.hash % TABLES];
    const start = (record.hash >>> 8) % tableSlots.length;
    for (let probeIndex = 0; probeIndex < tableSlots.length; probeIndex++) {
      const slot = tableSlots[(start + probeIndex) % tableSlots.length];
      if (slot.position === 0) {
        slot.hash = record.hash;
        slot.position = record.position;
        break;
      }
    }
  }

  // lay the tables out after the records
  const tablePositions = new Array<number>(TABLES).fill(0);
  let tableOffset = recordPosition;
  for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
    tablePositions[tableIndex] = tableOffset;
    tableOffset += hashTables[tableIndex].length * 8;
  }
  if (tableOffset > 0xffffffff) {
    throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
  }

  // write the header, then the records, then the tables
  const image = Buffer.alloc(tableOffset);
  for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
    image.writeUInt32LE(tablePositions[tableIndex], tableIndex * 8);
    image.writeUInt32LE(hashTables[tableIndex].length, tableIndex * 8 + 4);
  }
  for (const record of records) {
    image.writeUInt32LE(record.key.length, record.position);
    image.writeUInt32LE(record.value.length, record.position + 4);
    image.set(record.key, record.position + 8);
    image.set(record.value, record.position + 8 + record.key.length);
  }
  for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
    let tableWriteOffset = tablePositions[tableIndex];
    for (const slot of hashTables[tableIndex]) {
      image.writeUInt32LE(slot.hash, tableWriteOffset);
      image.writeUInt32LE(slot.position, tableWriteOffset + 4);
      tableWriteOffset += 8;
    }
  }
  return image;
};

// Streaming version of writeCdbImage for the bundle generator.
// blocklist.cdb holds about 3 million records, so building the whole
// image in one Buffer plus the entry copies would use far too much
// memory. Records stream to the file in chunks while (key hash, record
// position) pairs collect in typed arrays (~24 MB at 3 M records); the 256
// tables follow, then the header is written back over the reserved
// 2048 bytes. The image is byte-identical to buildCdbImage's for the same
// entries — same record order, same table sizes, same probing — with
// two contract differences: keys are NOT deduplicated (the sorted
// merge input is already unique; an exact duplicate check would need
// every key held in memory) and the iterable is consumed lazily so
// the generator's temp storage is released as soon as the loop ends.
export const writeCdbImageStream = (
  path: string,
  entries: Iterable<CdbEntry>,
  mode = 0o644,
): void => {
  const temporaryPath = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  const fileDescriptor = openSync(temporaryPath, 'w');
  const closeFile = (): void => {
    try {
      closeSync(fileDescriptor);
    } catch {
      /* already closed */
    }
  };
  try {
    // reserve the header — written non-positionally so the fd offset
    // advances past it; the real header replaces it with a positional
    // write at the end (positional writes leave the offset alone)
    writeSync(fileDescriptor, Buffer.alloc(HEADER_SIZE));

    let filePosition = HEADER_SIZE;
    let recordCount = 0;
    let arrayCapacity = 1 << 16;
    let recordHashes = new Uint32Array(arrayCapacity);
    let recordPositions = new Uint32Array(arrayCapacity);
    const tableBuckets: number[][] = Array.from({ length: TABLES }, () => []);
    const writeChunk = Buffer.allocUnsafe(1 << 20);
    let chunkBytesUsed = 0;
    const flushChunk = (): void => {
      if (chunkBytesUsed > 0) {
        writeSync(fileDescriptor, writeChunk, 0, chunkBytesUsed);
        chunkBytesUsed = 0;
      }
    };
    const appendBytes = (bytes: Uint8Array): void => {
      if (bytes.length > writeChunk.length) {
        flushChunk();
        writeSync(fileDescriptor, bytes, 0, bytes.length);
        return;
      }
      if (chunkBytesUsed + bytes.length > writeChunk.length) {
        flushChunk();
      }
      writeChunk.set(bytes, chunkBytesUsed);
      chunkBytesUsed += bytes.length;
    };
    for (const { key, value } of entries) {
      if (key.length === 0) {
        throw new NxdError('invalid', 'cdb: empty key');
      }
      if (filePosition + 8 + key.length + value.length > 0xffffffff) {
        throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
      }
      if (recordCount === arrayCapacity) {
        arrayCapacity *= 2;
        const next = new Uint32Array(arrayCapacity);
        next.set(recordHashes);
        recordHashes = next;
        const nextPositions = new Uint32Array(arrayCapacity);
        nextPositions.set(recordPositions);
        recordPositions = nextPositions;
      }
      const keyHash = hashCdbKey(key);
      const recordHeader = Buffer.allocUnsafe(8);
      recordHeader.writeUInt32LE(key.length, 0);
      recordHeader.writeUInt32LE(value.length, 4);
      appendBytes(recordHeader);
      appendBytes(key);
      appendBytes(value);
      recordHashes[recordCount] = keyHash;
      recordPositions[recordCount] = filePosition;
      tableBuckets[keyHash % TABLES].push(recordCount);
      filePosition += 8 + key.length + value.length;
      recordCount++;
    }
    flushChunk();

    // write one table per bucket and collect the header entries
    const header = Buffer.alloc(HEADER_SIZE);
    for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
      const bucketRecordIndexes = tableBuckets[tableIndex];
      const tableSlotCount = Math.max(
        MIN_TABLE_SLOTS,
        bucketRecordIndexes.length * SLOTS_PER_RECORD,
      );
      if (filePosition + tableSlotCount * 8 > 0xffffffff) {
        throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
      }

      header.writeUInt32LE(filePosition, tableIndex * 8);
      header.writeUInt32LE(tableSlotCount, tableIndex * 8 + 4);

      const table = Buffer.alloc(tableSlotCount * 8);
      for (const recordIndex of bucketRecordIndexes) {
        const keyHash = recordHashes[recordIndex];
        let slot = (keyHash >>> 8) % tableSlotCount;
        for (;;) {
          const slotOffset = slot * 8;
          if (table.readUInt32LE(slotOffset + 4) === 0) {
            table.writeUInt32LE(keyHash, slotOffset);
            table.writeUInt32LE(recordPositions[recordIndex], slotOffset + 4);
            break;
          }
          slot = (slot + 1) % tableSlotCount;
        }
      }

      writeSync(fileDescriptor, table, 0, table.length);
      filePosition += table.length;
    }

    // seek back and write the real header over the reserved bytes
    writeSync(fileDescriptor, header, 0, HEADER_SIZE, 0);
    closeFile();
    chmodSync(temporaryPath, mode);
    renameSync(temporaryPath, path);
  } catch (error) {
    closeFile();
    try {
      unlinkSync(temporaryPath);
    } catch {
      /* already gone */
    }
    throw error;
  }
};

// atomic replace like core/runtime/fsx.ts atomicWrite, but binary: the
// temporary file is renamed over the target so a reader reopening by path
// never sees a half-written cdb
export const writeCdbImage = (
  path: string,
  entries: readonly CdbEntry[],
  mode = 0o644,
): void => {
  const image = buildCdbImage(entries);
  const temporaryPath = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  try {
    writeFileSync(temporaryPath, image);
    chmodSync(temporaryPath, mode);
    renameSync(temporaryPath, path);
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch {
      /* already gone */
    }
    throw error;
  }
};
