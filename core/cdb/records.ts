// the bundle's key/value layouts, both directions. blocklist.cdb keys
// are DNS wire names (core/cdb/names.ts) and 2-byte category-mask
// values; users.cdb keys are profile SNI strings and
// `u/<user>/<profile>` aliases, and values are v1 binary user
// records. the dnsdist Lua readers parse the same layouts — encode
// and decode change together.
import type { ListCategory } from '../store/tables/lists.ts';

import { LIST_CATEGORIES } from '../lists/sources.ts';
import { NxdError } from '../runtime/errors.ts';

// category to bit position, fixed by LIST_CATEGORIES order. eight
// categories fit one byte; a ninth would need a new record version,
// so the map throws instead of wrapping.
export const CATEGORY_BIT_POSITIONS: ReadonlyMap<ListCategory, number> =
  new Map(LIST_CATEGORIES.map((category, bitIndex) => [category, bitIndex]));

export const buildCategoryMask = (
  categories: Iterable<ListCategory>,
): number => {
  let mask = 0;
  for (const category of categories) {
    const bit = CATEGORY_BIT_POSITIONS.get(category);
    if (bit === undefined || bit > 7) {
      throw new NxdError('invalid', `cdb: no bit for category ${category}`);
    }
    mask |= 1 << bit;
  }
  return mask;
};

export const decodeCategoryMask = (mask: number): ListCategory[] => {
  return LIST_CATEGORIES.filter(
    (_, bitIndex) => (mask & (1 << bitIndex)) !== 0,
  );
};

// blocklist.cdb value: byte 0 = categories that block this exact name
// only, byte 1 = categories that block this name and everything below
// it. dnsdist first uses the most specific listed ancestor, so the
// generator copies every listed ancestor's byte-1 mask into the child.
export const encodeBlocklistValue = (exact: number, below: number): Buffer => {
  return Buffer.from([exact & 0xff, below & 0xff]);
};

export const decodeBlocklistValue = (
  valueBytes: Uint8Array,
): { below: number; exact: number } => {
  if (valueBytes.length !== 2) {
    throw new NxdError(
      'invalid',
      `cdb: bad blocklist value ${valueBytes.length}`,
    );
  }
  return { below: valueBytes[1], exact: valueBytes[0] };
};

// one own-domain rule inside the user record: allow/deny plus below =
// the regex kind ((\.|^)name$ — name and everything under it);
// below = false is the exact kind.
export interface OwnDomainRule {
  action: 'allow' | 'deny';
  below: boolean;
  name: string;
}

// users.cdb record v1 — a fixed 18-byte header then length-prefixed
// strings and rules, chosen so the Lua reader only needs
// string.byte/string.sub:
//   0  u8    version (= 1)
//   1  u8    profile's blocklist category mask (same bits as above)
//   2  u8    flags — bit0 = stats off, bit1 = threat log off
//   3  u8    reserved — always 0; reusing it needs a record-version bump
//   4  u32be debug expiry epoch seconds (0 = none)
//   8  u32be per-profile qps limit (0 = none)
//   12 u32be account-wide qps limit (0 = none)
//   16 u16be own-rule count
//   18 u8 userLen + user, u8 profileLen + profile, u8 acctLen + acct
//   …  per rule: u8 (bit0 allow, bit1 below) + u8 nameLen + name
export const USER_RECORD_VERSION = 1;

export interface UserRecord {
  accountLimit: number;
  acct: string;
  categories: number;
  debugUntil: number;
  ownRules: OwnDomainRule[];
  profile: string;
  statsOff: boolean;
  threatlogOff: boolean;
  user: string;
  userLimit: number;
}

const RULE_ALLOW = 1;
const RULE_BELOW = 2;

export const encodeUserRecord = (record: UserRecord): Buffer => {
  const rules = [...record.ownRules].sort((leftRule, rightRule) => {
    if (leftRule.name !== rightRule.name) {
      return leftRule.name < rightRule.name ? -1 : 1;
    }
    if (leftRule.action !== rightRule.action) {
      return leftRule.action < rightRule.action ? -1 : 1;
    }
    return Number(leftRule.below) - Number(rightRule.below);
  });
  if (rules.length > 0xffff) {
    throw new NxdError('limit', `cdb: too many own rules ${rules.length}`);
  }

  // size the record exactly: fixed header, strings, then rules
  let recordLength =
    21 +
    Buffer.byteLength(record.user) +
    Buffer.byteLength(record.profile) +
    Buffer.byteLength(record.acct);
  for (const rule of rules) {
    recordLength += 2 + Buffer.byteLength(rule.name);
  }

  const encodedRecord = Buffer.alloc(recordLength);
  encodedRecord[0] = USER_RECORD_VERSION;
  encodedRecord[1] = record.categories & 0xff;
  encodedRecord[2] = (record.statsOff ? 1 : 0) | (record.threatlogOff ? 2 : 0);
  encodedRecord[3] = 0; // reserved zero — reusing this byte needs a record-version bump
  encodedRecord.writeUInt32BE(record.debugUntil >>> 0, 4);
  encodedRecord.writeUInt32BE(record.userLimit >>> 0, 8);
  encodedRecord.writeUInt32BE(record.accountLimit >>> 0, 12);
  encodedRecord.writeUInt16BE(rules.length, 16);

  let offset = 18;
  const writeLengthPrefixedString = (value: string): void => {
    const byteLength = Buffer.byteLength(value);
    if (byteLength > 255) {
      throw new NxdError('invalid', `cdb: field too long ${byteLength}`);
    }
    encodedRecord[offset++] = byteLength;
    offset += encodedRecord.write(value, offset, 'utf8');
  };

  writeLengthPrefixedString(record.user);
  writeLengthPrefixedString(record.profile);
  writeLengthPrefixedString(record.acct);

  for (const rule of rules) {
    encodedRecord[offset++] =
      (rule.action === 'allow' ? RULE_ALLOW : 0) |
      (rule.below ? RULE_BELOW : 0);
    writeLengthPrefixedString(rule.name);
  }
  return encodedRecord;
};

export const decodeUserRecord = (bytes: Uint8Array): UserRecord => {
  const recordBytes = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  );
  if (recordBytes.length < 18 || recordBytes[0] !== USER_RECORD_VERSION) {
    throw new NxdError('invalid', 'cdb: bad user record');
  }
  const ruleCount = recordBytes.readUInt16BE(16);
  let offset = 18;
  const readLengthPrefixedString = (): string => {
    if (offset + 1 > recordBytes.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const byteLength = recordBytes[offset++];
    if (offset + byteLength > recordBytes.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const value = recordBytes.toString('utf8', offset, offset + byteLength);
    offset += byteLength;
    return value;
  };
  const user = readLengthPrefixedString();
  const profile = readLengthPrefixedString();
  const acct = readLengthPrefixedString();

  const ownRules: OwnDomainRule[] = [];
  for (let ruleIndex = 0; ruleIndex < ruleCount; ruleIndex++) {
    if (offset + 1 > recordBytes.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const flags = recordBytes[offset++];
    ownRules.push({
      action: (flags & RULE_ALLOW) !== 0 ? 'allow' : 'deny',
      below: (flags & RULE_BELOW) !== 0,
      name: readLengthPrefixedString(),
    });
  }
  return {
    accountLimit: recordBytes.readUInt32BE(12),
    acct,
    categories: recordBytes[1],
    debugUntil: recordBytes.readUInt32BE(4),
    ownRules,
    profile,
    statsOff: (recordBytes[2] & 1) !== 0,
    threatlogOff: (recordBytes[2] & 2) !== 0,
    user,
    userLimit: recordBytes.readUInt32BE(8),
  };
};
