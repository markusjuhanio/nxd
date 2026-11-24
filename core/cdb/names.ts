// core/cdb/names.ts — the DNS wire-name encoding shared by the cdb
// generator, commands/system/cdb-fixture.ts and the future dnsdist
// lookups (roadmap 2b A4): one format so the three can never drift.
// Keys are lowercase — dnsdist lowercases the query name before
// lookup, so the stored form must match.
import { NxdError } from '../runtime/errors.ts';

// 'www.example.com' → <3>www<7>example<3>com<0> (one length byte per
// label, a root zero terminator — the DNS wire format cdb lookups key
// on). Letters are lowercased to match the lookup side.
export const wireName = (name: string): Buffer => {
  const lower = name.toLowerCase();
  const labels = lower.split('.');
  let len = 1;
  for (const l of labels) {
    // a non-ASCII label would write multi-byte utf8 under a length
    // byte that counts chars — reject instead of corrupting the key
    if (l.length === 0 || l.length > 63 || Buffer.byteLength(l) !== l.length) {
      throw new NxdError('invalid', `bad wire name: ${name}`);
    }
    len += l.length + 1;
  }
  const out = Buffer.alloc(len);
  let off = 0;
  for (const l of labels) {
    out[off++] = l.length;
    out.write(l, off, 'utf8');
    off += l.length;
  }
  out[off] = 0;
  return out;
};

// The wireName inverse — decodes a stored key back to dotted text.
// Only tests call it today (why/inspect work on the qname, not the
// stored key).
export const unwireName = (buf: Uint8Array): string => {
  const labels: string[] = [];
  let off = 0;
  for (;;) {
    if (off >= buf.length) {
      throw new NxdError('invalid', 'cdb: truncated wire name');
    }
    const len = buf[off++];
    if (len === 0) {
      return labels.join('.');
    }
    if (off + len > buf.length) {
      throw new NxdError('invalid', 'cdb: truncated wire name');
    }
    labels.push(
      Buffer.from(buf.buffer, buf.byteOffset + off, len).toString('utf8'),
    );
    off += len;
  }
};

// 'x.ads.example.com' → 'com.example.ads.x' — a sort key whose order
// is parent-first, so a sorted scan can propagate a parent's
// "name and below" set down to listed children in one pass.
export const revName = (name: string): string =>
  name.split('.').reverse().join('.');
