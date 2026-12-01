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

interface Rec {
  hash: number;
  key: Uint8Array;
  pos: number;
  value: Uint8Array;
}

interface Slot {
  hash: number;
  pos: number;
}

const HEADER_SIZE = 2048;
const TABLES = 256;
// table length is twice the record count (~50% load) so every probe
// terminates at an empty slot; empty tables still get one slot — a
// zero-length table would make the reader's (h >> 8) % len divide by zero
const SLOTS_PER_RECORD = 2;
const MIN_TABLE_SLOTS = 1;

// Exported for core/cdb/read.ts — the reader probes with the same hash.
export const hashKey = (key: Uint8Array): number => {
  // cdb hash h = ((h << 5) + h) ^ c, seed 5381 — djb2-xor over raw key bytes
  let h = 5381;
  for (const c of key) {
    h = (Math.imul(h, 33) ^ c) >>> 0;
  }
  return h;
};

export const buildCdb = (entries: readonly CdbEntry[]): Buffer => {
  const seen = new Set<string>();
  let pos = HEADER_SIZE;
  const recs: Rec[] = entries.map((e) => {
    if (e.key.length === 0) {
      throw new NxdError('invalid', 'cdb: empty key');
    }
    const hex = Buffer.from(e.key).toString('hex');
    if (seen.has(hex)) {
      throw new NxdError('invalid', `cdb: duplicate key ${hex}`);
    }
    seen.add(hex);
    const r: Rec = {
      hash: hashKey(e.key),
      key: e.key,
      pos,
      value: e.value,
    };
    pos += 8 + e.key.length + e.value.length;
    return r;
  });
  if (pos > 0xffffffff) {
    throw new NxdError('limit', 'cdb: records exceed 4 GiB');
  }

  // size each table from its bucket count
  const counts = new Array<number>(TABLES).fill(0);
  for (const r of recs) {
    counts[r.hash % TABLES] += 1;
  }
  const tables: Slot[][] = Array.from({ length: TABLES }, (_, t) =>
    Array.from(
      { length: Math.max(MIN_TABLE_SLOTS, counts[t] * SLOTS_PER_RECORD) },
      () => ({ hash: 0, pos: 0 }),
    ),
  );

  // fill the tables by linear probing
  for (const r of recs) {
    const slots = tables[r.hash % TABLES];
    const start = (r.hash >>> 8) % slots.length;
    for (let j = 0; j < slots.length; j++) {
      const s = slots[(start + j) % slots.length];
      if (s.pos === 0) {
        s.hash = r.hash;
        s.pos = r.pos;
        break;
      }
    }
  }

  // lay the tables out after the records
  const tablePos = new Array<number>(TABLES).fill(0);
  let tableOffset = pos;
  for (let t = 0; t < TABLES; t++) {
    tablePos[t] = tableOffset;
    tableOffset += tables[t].length * 8;
  }
  if (tableOffset > 0xffffffff) {
    throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
  }

  // write the header, then the records, then the tables
  const out = Buffer.alloc(tableOffset);
  for (let t = 0; t < TABLES; t++) {
    out.writeUInt32LE(tablePos[t], t * 8);
    out.writeUInt32LE(tables[t].length, t * 8 + 4);
  }
  for (const r of recs) {
    out.writeUInt32LE(r.key.length, r.pos);
    out.writeUInt32LE(r.value.length, r.pos + 4);
    out.set(r.key, r.pos + 8);
    out.set(r.value, r.pos + 8 + r.key.length);
  }
  for (let t = 0; t < TABLES; t++) {
    let o = tablePos[t];
    for (const s of tables[t]) {
      out.writeUInt32LE(s.hash, o);
      out.writeUInt32LE(s.pos, o + 4);
      o += 8;
    }
  }
  return out;
};

// Streaming version of writeCdb for the bundle generator.
// blocklist.cdb holds about 3 million records, so building the whole
// image in one Buffer plus the entry copies would use far too much
// memory. Records stream to the file in chunks while (hash, pos)
// pairs collect in typed arrays (~24 MB at 3 M records); the 256
// tables follow, then the header is written back over the reserved
// 2048 bytes. The image is byte-identical to buildCdb's for the same
// entries — same record order, same table sizes, same probing — with
// two contract differences: keys are NOT deduplicated (the sorted
// merge input is already unique; an exact duplicate check would need
// every key held in memory) and the iterable is consumed lazily so
// the generator's temp storage is released as soon as the loop ends.
export const writeCdbStream = (
  path: string,
  entries: Iterable<CdbEntry>,
  mode = 0o644,
): void => {
  const tmp = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  const fd = openSync(tmp, 'w');
  const close = (): void => {
    try {
      closeSync(fd);
    } catch {
      /* already closed */
    }
  };
  try {
    // reserve the header — written non-positionally so the fd offset
    // advances past it; the real header replaces it with a positional
    // write at the end (positional writes leave the offset alone)
    writeSync(fd, Buffer.alloc(HEADER_SIZE));

    let pos = HEADER_SIZE;
    let n = 0;
    let cap = 1 << 16;
    let hashes = new Uint32Array(cap);
    let positions = new Uint32Array(cap);
    const buckets: number[][] = Array.from({ length: TABLES }, () => []);
    const chunk = Buffer.allocUnsafe(1 << 20);
    let used = 0;
    const flush = (): void => {
      if (used > 0) {
        writeSync(fd, chunk, 0, used);
        used = 0;
      }
    };
    const put = (buf: Uint8Array): void => {
      if (buf.length > chunk.length) {
        flush();
        writeSync(fd, buf, 0, buf.length);
        return;
      }
      if (used + buf.length > chunk.length) {
        flush();
      }
      chunk.set(buf, used);
      used += buf.length;
    };
    for (const { key, value } of entries) {
      if (key.length === 0) {
        throw new NxdError('invalid', 'cdb: empty key');
      }
      if (pos + 8 + key.length + value.length > 0xffffffff) {
        throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
      }
      if (n === cap) {
        cap *= 2;
        const next = new Uint32Array(cap);
        next.set(hashes);
        hashes = next;
        const nextPos = new Uint32Array(cap);
        nextPos.set(positions);
        positions = nextPos;
      }
      const h = hashKey(key);
      const lens = Buffer.allocUnsafe(8);
      lens.writeUInt32LE(key.length, 0);
      lens.writeUInt32LE(value.length, 4);
      put(lens);
      put(key);
      put(value);
      hashes[n] = h;
      positions[n] = pos;
      buckets[h % TABLES].push(n);
      pos += 8 + key.length + value.length;
      n++;
    }
    flush();

    // write one table per bucket and collect the header entries
    const header = Buffer.alloc(HEADER_SIZE);
    for (let t = 0; t < TABLES; t++) {
      const recs = buckets[t];
      const len = Math.max(MIN_TABLE_SLOTS, recs.length * SLOTS_PER_RECORD);
      if (pos + len * 8 > 0xffffffff) {
        throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
      }

      header.writeUInt32LE(pos, t * 8);
      header.writeUInt32LE(len, t * 8 + 4);

      const table = Buffer.alloc(len * 8);
      for (const i of recs) {
        const h = hashes[i];
        let slot = (h >>> 8) % len;
        for (;;) {
          const off = slot * 8;
          if (table.readUInt32LE(off + 4) === 0) {
            table.writeUInt32LE(h, off);
            table.writeUInt32LE(positions[i], off + 4);
            break;
          }
          slot = (slot + 1) % len;
        }
      }

      writeSync(fd, table, 0, table.length);
      pos += table.length;
    }

    // seek back and write the real header over the reserved bytes
    writeSync(fd, header, 0, HEADER_SIZE, 0);
    close();
    chmodSync(tmp, mode);
    renameSync(tmp, path);
  } catch (err) {
    close();
    try {
      unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw err;
  }
};

// atomic replace like core/runtime/fsx.ts atomicWrite, but binary: the
// tmp file is renamed over the target so a reader reopening by path
// never sees a half-written cdb
export const writeCdb = (
  path: string,
  entries: readonly CdbEntry[],
  mode = 0o644,
): void => {
  const image = buildCdb(entries);
  const tmp = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  try {
    writeFileSync(tmp, image);
    chmodSync(tmp, mode);
    renameSync(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw err;
  }
};
