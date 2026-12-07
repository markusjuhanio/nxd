// Tests for core/cdb/records.ts — the blocklist and users.cdb
// key/value layouts, both directions.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildCategoryMask,
  CATEGORY_BIT_POSITIONS,
  decodeBlocklistValue,
  decodeCategoryMask,
  decodeUserRecord,
  encodeBlocklistValue,
  encodeUserRecord,
} from '../../../core/cdb/records.ts';
import { LIST_CATEGORIES } from '../../../core/lists/sources.ts';

void test('buildCategoryMask/decodeCategoryMask round-trip every category', () => {
  assert.equal(CATEGORY_BIT_POSITIONS.size, LIST_CATEGORIES.length);
  const mask = buildCategoryMask(['ads', 'threat']);
  assert.deepEqual(decodeCategoryMask(mask).sort(), ['ads', 'threat']);
  assert.deepEqual(
    decodeCategoryMask(buildCategoryMask(LIST_CATEGORIES)),
    LIST_CATEGORIES,
  );
  assert.equal(buildCategoryMask([]), 0);
});

void test('encode/decodeBlocklistValue round-trips the two masks', () => {
  assert.deepEqual(decodeBlocklistValue(encodeBlocklistValue(0x05, 0xa2)), {
    below: 0xa2,
    exact: 0x05,
  });
  assert.throws(() => decodeBlocklistValue(Buffer.from([1])), /bad blocklist/);
  assert.throws(
    () => decodeBlocklistValue(Buffer.from([1, 2, 3])),
    /bad blocklist/,
  );
});

const REC = {
  accountLimit: 500,
  acct: 'a1x',
  categories: buildCategoryMask(['ads', 'threat']),
  debugUntil: 1893456000,
  ownRules: [
    { action: 'deny' as const, below: true, name: 'b.example.com' },
    { action: 'allow' as const, below: false, name: 'a.example.com' },
  ],
  profile: 'kids',
  statsOff: true,
  threatlogOff: true,
  user: 'a1x_liisa',
  userLimit: 100,
};

void test('encode/decodeUserRecord round-trips every field', () => {
  const encoded = encodeUserRecord(REC);
  assert.equal(encoded[2], 3);
  // byte 3 is the reserved former profile-number slot — always 0
  assert.equal(encoded[3], 0);
  const got = decodeUserRecord(encoded);
  // rules come back sorted by name — the stored order
  assert.deepEqual(got, {
    ...REC,
    ownRules: [...REC.ownRules].sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    ),
  });
});

void test('encodeUserRecord empty + single-byte fields', () => {
  const got = decodeUserRecord(
    encodeUserRecord({
      accountLimit: 0,
      acct: 'a',
      categories: 0,
      debugUntil: 0,
      ownRules: [],
      profile: 'default',
      statsOff: false,
      threatlogOff: false,
      user: 'u',
      userLimit: 0,
    }),
  );
  assert.equal(got.categories, 0);
  assert.equal(got.debugUntil, 0);
  assert.deepEqual(got.ownRules, []);
  assert.equal(got.statsOff, false);
  assert.equal(got.threatlogOff, false);
});

void test('decodeUserRecord rejects bad version and truncation', () => {
  const good = encodeUserRecord(REC);
  const badVer = Buffer.from(good);
  badVer[0] = 9;
  assert.throws(() => decodeUserRecord(badVer), /bad user record/);
  assert.throws(
    () => decodeUserRecord(good.subarray(0, 10)),
    /bad user record/,
  );
  const truncated = Buffer.from(good);
  truncated.writeUInt16BE(5, 16); // claims 5 rules, has 2
  assert.throws(() => decodeUserRecord(truncated), /truncated/);
});

void test('encodeUserRecord rejects an over-255-byte field', () => {
  assert.throws(
    () => encodeUserRecord({ ...REC, user: 'u'.repeat(256) }),
    /field too long/,
  );
});
