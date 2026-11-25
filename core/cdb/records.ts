import type { ListCategory } from '../store/db.ts';

import { LIST_CATEGORIES } from '../lists/sources.ts';
// core/cdb/records.ts — the bundle's key/value layouts, both
// directions (roadmap 2b A4). blocklist.cdb keys are DNS wire names
// (core/cdb/names.ts) and 2-byte category-mask values; users.cdb keys
// are the raw DoH path and DoT SNI strings and v1 binary user
// records. The dnsdist Lua readers parse the same layouts — encode
// and decode change together.
import { NxdError } from '../runtime/errors.ts';

// category → bit position, fixed by LIST_CATEGORIES order. A4 ships
// eight categories so a mask fits one byte; a ninth would need the
// record format bumped, so the map throws instead of wrapping.
export const CATEGORY_BITS: ReadonlyMap<ListCategory, number> = new Map(
  LIST_CATEGORIES.map((c, i) => [c, i]),
);

export const categoryMask = (cats: Iterable<ListCategory>): number => {
  let m = 0;
  for (const c of cats) {
    const bit = CATEGORY_BITS.get(c);
    if (bit === undefined || bit > 7) {
      throw new NxdError('invalid', `cdb: no bit for category ${c}`);
    }
    m |= 1 << bit;
  }
  return m;
};

export const maskCategories = (mask: number): ListCategory[] =>
  LIST_CATEGORIES.filter((_, i) => (mask & (1 << i)) !== 0);

// blocklist.cdb value: byte 0 = categories that block this exact name
// only, byte 1 = categories that block this name and everything below
// it. dnsdist's first match is the most specific listed ancestor, so a
// listed child carries every listed ancestor's byte-1 mask in its own
// (the generator does the propagation).
export const encodeBlockValue = (exact: number, below: number): Buffer =>
  Buffer.from([exact & 0xff, below & 0xff]);

export const decodeBlockValue = (
  v: Uint8Array,
): { below: number; exact: number } => {
  if (v.length !== 2) {
    throw new NxdError('invalid', `cdb: bad blocklist value ${v.length}`);
  }
  return { below: v[1], exact: v[0] };
};

// One own-domain rule inside the user record: allow/deny plus below =
// the Pi-hole 'regex' kind ((\.|^)name$ — name and everything under
// it); below = false is the 'exact' kind.
export interface OwnRule {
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
//   3  u8    reserved — was the ECS profile number; always 0 since C2-2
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
  ownRules: OwnRule[];
  profile: string;
  statsOff: boolean;
  threatlogOff: boolean;
  user: string;
  userLimit: number;
}

const RULE_ALLOW = 1;
const RULE_BELOW = 2;

export const encodeUserRecord = (r: UserRecord): Buffer => {
  const rules = [...r.ownRules].sort((a, b) =>
    a.name < b.name
      ? -1
      : a.name > b.name
        ? 1
        : a.action < b.action
          ? -1
          : a.action > b.action
            ? 1
            : Number(a.below) - Number(b.below),
  );
  if (rules.length > 0xffff) {
    throw new NxdError('limit', `cdb: too many own rules ${rules.length}`);
  }
  let len =
    21 +
    Buffer.byteLength(r.user) +
    Buffer.byteLength(r.profile) +
    Buffer.byteLength(r.acct);
  for (const rule of rules) {
    len += 2 + Buffer.byteLength(rule.name);
  }
  const out = Buffer.alloc(len);
  out[0] = USER_RECORD_VERSION;
  out[1] = r.categories & 0xff;
  out[2] = (r.statsOff ? 1 : 0) | (r.threatlogOff ? 2 : 0);
  out[3] = 0; // reserved — the ECS profile number left with C2-2
  out.writeUInt32BE(r.debugUntil >>> 0, 4);
  out.writeUInt32BE(r.userLimit >>> 0, 8);
  out.writeUInt32BE(r.accountLimit >>> 0, 12);
  out.writeUInt16BE(rules.length, 16);
  let off = 18;
  const putStr = (s: string): void => {
    const n = Buffer.byteLength(s);
    if (n > 255) {
      throw new NxdError('invalid', `cdb: field too long ${n}`);
    }
    out[off++] = n;
    off += out.write(s, off, 'utf8');
  };
  putStr(r.user);
  putStr(r.profile);
  putStr(r.acct);
  for (const rule of rules) {
    out[off++] =
      (rule.action === 'allow' ? RULE_ALLOW : 0) |
      (rule.below ? RULE_BELOW : 0);
    putStr(rule.name);
  }
  return out;
};

export const decodeUserRecord = (buf: Uint8Array): UserRecord => {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length < 18 || b[0] !== USER_RECORD_VERSION) {
    throw new NxdError('invalid', 'cdb: bad user record');
  }
  const ruleCount = b.readUInt16BE(16);
  let off = 18;
  const getStr = (): string => {
    if (off + 1 > b.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const n = b[off++];
    if (off + n > b.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const s = b.toString('utf8', off, off + n);
    off += n;
    return s;
  };
  const user = getStr();
  const profile = getStr();
  const acct = getStr();
  const ownRules: OwnRule[] = [];
  for (let i = 0; i < ruleCount; i++) {
    if (off + 1 > b.length) {
      throw new NxdError('invalid', 'cdb: truncated user record');
    }
    const flags = b[off++];
    ownRules.push({
      action: (flags & RULE_ALLOW) !== 0 ? 'allow' : 'deny',
      below: (flags & RULE_BELOW) !== 0,
      name: getStr(),
    });
  }
  return {
    accountLimit: b.readUInt32BE(12),
    acct,
    categories: b[1],
    debugUntil: b.readUInt32BE(4),
    ownRules,
    profile,
    statsOff: (b[2] & 1) !== 0,
    threatlogOff: (b[2] & 2) !== 0,
    user,
    userLimit: b.readUInt32BE(8),
  };
};
