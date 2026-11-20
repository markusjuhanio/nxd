// core/cdb/write.ts — build a constant cdb database image
// (https://cdb.cr.yp.to/format.html): a 2048-byte header of 256
// position/length pairs, sequential records, then 256 linear-probed
// hash tables. dnsdist reads these via newCDBKVStore (its cdb.cc wraps
// tinycdb). commands/system/cdb-fixture.ts and the roadmap-2b-A4
// generator share this writer so their bytes can never disagree.
import { randomBytes } from 'node:crypto';
import { chmodSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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
// table length is twice the record count (~50% load, cdbmake parity) so
// every probe terminates at an empty slot; empty tables still get one
// slot — a zero-length table would make the reader's (h >> 8) % len
// divide by zero
const SLOTS_PER_RECORD = 2;
const MIN_TABLE_SLOTS = 1;

const hashKey = (key: Uint8Array): number => {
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
  const tablePos = new Array<number>(TABLES).fill(0);
  let tableOffset = pos;
  for (let t = 0; t < TABLES; t++) {
    tablePos[t] = tableOffset;
    tableOffset += tables[t].length * 8;
  }
  if (tableOffset > 0xffffffff) {
    throw new NxdError('limit', 'cdb: file exceeds 4 GiB');
  }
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
