// Read and verify cdb images: openCdb validates the header's 256 table
// pointers, cdbLookup probes one key like tinycdb does, cdbRecords walks
// the record area. Used to verify a bundle version before it goes live
// and by the tests; the dnsdist reader stays tinycdb — this side never
// needs to be fast.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

import { NxdError } from '../runtime/errors.ts';
import { hashKey } from './write.ts';

export interface CdbImage {
  image: Buffer;
  recordsEnd: number;
  tables: { len: number; pos: number }[];
}

const HEADER_SIZE = 2048;
const TABLES = 256;

// Header pass: every table pointer must sit after the header and fit
// inside the file. The record area runs from HEADER_SIZE to the first
// table — the smallest table position.
export const openCdb = (image: Buffer): CdbImage => {
  if (image.length < HEADER_SIZE) {
    throw new NxdError('invalid', 'cdb: file too small');
  }
  const tables: { len: number; pos: number }[] = [];
  let recordsEnd = image.length;
  for (let t = 0; t < TABLES; t++) {
    const pos = image.readUInt32LE(t * 8);
    const len = image.readUInt32LE(t * 8 + 4);
    if (len === 0) {
      tables.push({ len: 0, pos: 0 });
      continue;
    }
    if (
      pos < HEADER_SIZE ||
      pos > image.length ||
      len > Math.floor((image.length - pos) / 8)
    ) {
      throw new NxdError('invalid', `cdb: bad table ${t}`);
    }
    recordsEnd = Math.min(recordsEnd, pos);
    tables.push({ len, pos });
  }
  return { image, recordsEnd, tables };
};

// The cdb probe: hash the key, start at (h >> 8) % len in its table,
// walk until an empty slot (miss) or a matching hash+key (hit).
// Malformed slots throw — a verifier must report corruption instead of
// quietly returning a miss.
export const cdbLookup = (cdb: CdbImage, key: Uint8Array): Buffer | null => {
  const { image, recordsEnd, tables } = cdb;
  const h = hashKey(key);
  const { len, pos } = tables[h % TABLES] ?? { len: 0, pos: 0 };
  if (len === 0) {
    return null;
  }
  let slot = (h >>> 8) % len;
  for (let probe = 0; probe < len; probe++) {
    const off = pos + slot * 8;
    const recPos = image.readUInt32LE(off + 4);
    if (recPos === 0) {
      return null;
    }
    if (image.readUInt32LE(off) === h) {
      if (recPos + 8 > recordsEnd) {
        throw new NxdError('invalid', 'cdb: bad record pointer');
      }

      const klen = image.readUInt32LE(recPos);
      const dlen = image.readUInt32LE(recPos + 4);
      if (recPos + 8 + klen + dlen > recordsEnd) {
        throw new NxdError('invalid', 'cdb: truncated record');
      }

      const k = image.subarray(recPos + 8, recPos + 8 + klen);
      if (klen === key.length && k.equals(key)) {
        return image.subarray(recPos + 8 + klen, recPos + 8 + klen + dlen);
      }
    }
    slot = (slot + 1) % len;
  }
  return null;
};

// Walk the record area sequentially — verification counts records and
// samples keys this way. A torn or rewritten record throws.
export const cdbRecords = function* cdbRecords(
  cdb: CdbImage,
): Generator<{ key: Buffer; value: Buffer }, number> {
  const { image, recordsEnd } = cdb;
  let pos = HEADER_SIZE;
  let n = 0;
  while (pos < recordsEnd) {
    if (pos + 8 > recordsEnd) {
      throw new NxdError('invalid', 'cdb: truncated record');
    }
    const klen = image.readUInt32LE(pos);
    const dlen = image.readUInt32LE(pos + 4);
    if (pos + 8 + klen + dlen > recordsEnd) {
      throw new NxdError('invalid', 'cdb: truncated record');
    }
    yield {
      key: image.subarray(pos + 8, pos + 8 + klen),
      value: image.subarray(pos + 8 + klen, pos + 8 + klen + dlen),
    };
    pos += 8 + klen + dlen;
    n++;
  }
  return n;
};

// Count records from the 2048-byte header alone. Our writer sizes
// every table to len = max(1, records*2) (write.ts
// SLOTS_PER_RECORD/MIN_TABLE_SLOTS), so the count is the sum of each
// table's len divided by two and rounded down. A len-1 table is empty
// and contributes 0. Reading only the header avoids opening a ~150 MB
// blocklist.cdb for the check `Lists` row's domains figure. Table
// pointers get openCdb's bounds checks against the file size. Return
// null on a missing, unreadable, short, or invalid file, in the same
// tolerant way as readIfExists.
export const cdbRecordCount = (path: string): number | null => {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch {
    return null;
  }
  try {
    const size = fstatSync(fd).size;
    if (size < HEADER_SIZE) {
      return null;
    }
    const head = Buffer.allocUnsafe(HEADER_SIZE);
    if (readSync(fd, head, 0, HEADER_SIZE, 0) !== HEADER_SIZE) {
      return null;
    }

    let records = 0;
    for (let t = 0; t < TABLES; t++) {
      const pos = head.readUInt32LE(t * 8);
      const len = head.readUInt32LE(t * 8 + 4);
      if (len === 0) {
        continue;
      }
      if (
        pos < HEADER_SIZE ||
        pos > size ||
        len > Math.floor((size - pos) / 8)
      ) {
        return null;
      }
      records += len >>> 1;
    }
    return records;
  } catch {
    return null;
  } finally {
    try {
      closeSync(fd);
    } catch {
      /* already closed */
    }
  }
};
