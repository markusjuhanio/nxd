// Read and verify cdb images: parseCdbImage validates the header's 256 table
// pointers, lookupCdbValue probes one key like tinycdb does, iterateCdbRecords walks
// the record area. Used to verify a bundle version before it goes live
// and by the tests; the dnsdist reader stays tinycdb — this side never
// needs to be fast.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

import { NxdError } from '../runtime/errors.ts';
import { hashCdbKey } from './write.ts';

export interface CdbImage {
  image: Buffer;
  recordsEnd: number;
  tables: { position: number; slotCount: number }[];
}

const HEADER_SIZE = 2048;
const TABLES = 256;

// Header pass: every table pointer must sit after the header and fit
// inside the file. The record area runs from HEADER_SIZE to the first
// table — the smallest table position.
export const parseCdbImage = (image: Buffer): CdbImage => {
  if (image.length < HEADER_SIZE) {
    throw new NxdError('invalid', 'cdb: file too small');
  }
  const tables: { position: number; slotCount: number }[] = [];
  let recordsEnd = image.length;
  for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
    const tablePosition = image.readUInt32LE(tableIndex * 8);
    const tableSlotCount = image.readUInt32LE(tableIndex * 8 + 4);
    if (tableSlotCount === 0) {
      tables.push({ position: 0, slotCount: 0 });
      continue;
    }
    if (
      tablePosition < HEADER_SIZE ||
      tablePosition > image.length ||
      tableSlotCount > Math.floor((image.length - tablePosition) / 8)
    ) {
      throw new NxdError('invalid', `cdb: bad table ${tableIndex}`);
    }
    recordsEnd = Math.min(recordsEnd, tablePosition);
    tables.push({ position: tablePosition, slotCount: tableSlotCount });
  }
  return { image, recordsEnd, tables };
};

// The cdb probe hashes the key, starts at the table slot chosen by the hash,
// and walks until an empty slot (miss) or a matching hash+key (hit).
// Malformed slots throw — a verifier must report corruption instead of
// quietly returning a miss.
export const lookupCdbValue = (
  cdb: CdbImage,
  key: Uint8Array,
): Buffer | null => {
  const { image, recordsEnd, tables } = cdb;
  const keyHash = hashCdbKey(key);
  const { position, slotCount } = tables[keyHash % TABLES] ?? {
    position: 0,
    slotCount: 0,
  };
  if (slotCount === 0) {
    return null;
  }
  let slot = (keyHash >>> 8) % slotCount;
  for (let probe = 0; probe < slotCount; probe++) {
    const slotOffset = position + slot * 8;
    const recordPosition = image.readUInt32LE(slotOffset + 4);
    if (recordPosition === 0) {
      return null;
    }
    if (image.readUInt32LE(slotOffset) === keyHash) {
      if (recordPosition + 8 > recordsEnd) {
        throw new NxdError('invalid', 'cdb: bad record pointer');
      }

      const keyLength = image.readUInt32LE(recordPosition);
      const valueLength = image.readUInt32LE(recordPosition + 4);
      if (recordPosition + 8 + keyLength + valueLength > recordsEnd) {
        throw new NxdError('invalid', 'cdb: truncated record');
      }

      const candidateKey = image.subarray(
        recordPosition + 8,
        recordPosition + 8 + keyLength,
      );
      if (keyLength === key.length && candidateKey.equals(key)) {
        return image.subarray(
          recordPosition + 8 + keyLength,
          recordPosition + 8 + keyLength + valueLength,
        );
      }
    }
    slot = (slot + 1) % slotCount;
  }
  return null;
};

// Walk the record area sequentially — verification counts records and
// samples keys this way. A torn or rewritten record throws.
export const iterateCdbRecords = function* iterateCdbRecords(
  cdb: CdbImage,
): Generator<{ key: Buffer; value: Buffer }, number> {
  const { image, recordsEnd } = cdb;
  let recordPosition = HEADER_SIZE;
  let recordCount = 0;
  while (recordPosition < recordsEnd) {
    if (recordPosition + 8 > recordsEnd) {
      throw new NxdError('invalid', 'cdb: truncated record');
    }
    const keyLength = image.readUInt32LE(recordPosition);
    const valueLength = image.readUInt32LE(recordPosition + 4);
    if (recordPosition + 8 + keyLength + valueLength > recordsEnd) {
      throw new NxdError('invalid', 'cdb: truncated record');
    }
    yield {
      key: image.subarray(recordPosition + 8, recordPosition + 8 + keyLength),
      value: image.subarray(
        recordPosition + 8 + keyLength,
        recordPosition + 8 + keyLength + valueLength,
      ),
    };
    recordPosition += 8 + keyLength + valueLength;
    recordCount++;
  }
  return recordCount;
};

// Count records from the 2048-byte header alone. Our writer sizes
// every table to slotCount = max(1, records*2) (write.ts
// SLOTS_PER_RECORD/MIN_TABLE_SLOTS), so the count is the sum of each
// table's slotCount divided by two and rounded down. A slotCount-1 table is empty
// and contributes 0. Reading only the header avoids opening a ~150 MB
// blocklist.cdb for the check `Lists` row's domains figure. Table
// pointers get parseCdbImage's bounds checks against the file size. Return
// null on a missing, unreadable, short, or invalid file, in the same
// tolerant way as readIfExists.
export const readCdbRecordCount = (path: string): number | null => {
  let fileDescriptor: number;
  try {
    fileDescriptor = openSync(path, 'r');
  } catch {
    return null;
  }
  try {
    const size = fstatSync(fileDescriptor).size;
    if (size < HEADER_SIZE) {
      return null;
    }
    const header = Buffer.allocUnsafe(HEADER_SIZE);
    if (readSync(fileDescriptor, header, 0, HEADER_SIZE, 0) !== HEADER_SIZE) {
      return null;
    }

    let recordCount = 0;
    for (let tableIndex = 0; tableIndex < TABLES; tableIndex++) {
      const tablePosition = header.readUInt32LE(tableIndex * 8);
      const tableSlotCount = header.readUInt32LE(tableIndex * 8 + 4);
      if (tableSlotCount === 0) {
        continue;
      }
      if (
        tablePosition < HEADER_SIZE ||
        tablePosition > size ||
        tableSlotCount > Math.floor((size - tablePosition) / 8)
      ) {
        return null;
      }
      recordCount += tableSlotCount >>> 1;
    }
    return recordCount;
  } catch {
    return null;
  } finally {
    try {
      closeSync(fileDescriptor);
    } catch {
      /* already closed */
    }
  }
};
