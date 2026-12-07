// The DNS wire-name encoding shared by the cdb generator,
// commands/system/cdb-fixture.ts and the dnsdist lookups: one format so
// the three can never drift.
// Keys are lowercase — dnsdist lowercases the query name before
// lookup, so the stored form must match.
import { NxdError } from '../runtime/errors.ts';

// 'www.example.com' → <3>www<7>example<3>com<0> (one length byte per
// label, a root zero terminator — the DNS wire format cdb lookups key
// on). Letters are lowercased to match the lookup side.
export const encodeDnsWireName = (name: string): Buffer => {
  const lower = name.toLowerCase();
  const labels = lower.split('.');
  let encodedLength = 1;
  for (const label of labels) {
    // a non-ASCII label would write multi-byte utf8 under a length
    // byte that counts chars — reject instead of corrupting the key
    if (
      label.length === 0 ||
      label.length > 63 ||
      Buffer.byteLength(label) !== label.length
    ) {
      throw new NxdError('invalid', `bad wire name: ${name}`);
    }
    encodedLength += label.length + 1;
  }

  const encodedName = Buffer.alloc(encodedLength);
  let offset = 0;
  for (const label of labels) {
    encodedName[offset++] = label.length;
    encodedName.write(label, offset, 'utf8');
    offset += label.length;
  }
  encodedName[offset] = 0;
  return encodedName;
};

// The encodeDnsWireName inverse — decodes a stored key back to dotted text.
// Only tests call it today (why/inspect work on the qname, not the
// stored key).
export const decodeDnsWireName = (wireBytes: Uint8Array): string => {
  const labels: string[] = [];
  let offset = 0;
  for (;;) {
    if (offset >= wireBytes.length) {
      throw new NxdError('invalid', 'cdb: truncated wire name');
    }
    const labelLength = wireBytes[offset++];
    if (labelLength === 0) {
      return labels.join('.');
    }
    if (offset + labelLength > wireBytes.length) {
      throw new NxdError('invalid', 'cdb: truncated wire name');
    }
    labels.push(
      Buffer.from(
        wireBytes.buffer,
        wireBytes.byteOffset + offset,
        labelLength,
      ).toString('utf8'),
    );
    offset += labelLength;
  }
};

// 'x.ads.example.com' → 'com.example.ads.x' — a sort key whose order
// is parent-first, so a sorted scan can propagate a parent's
// "name and below" set down to listed children in one pass.
export const reverseDomainLabels = (name: string): string =>
  name.split('.').reverse().join('.');
