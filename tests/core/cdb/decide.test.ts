// Tests for core/cdb/decide.ts — the bundle's domain decision shared
// by why, the compare script and stage-C dnsdist: the two-lookup
// blocklist mask, own-rule matching, allow→deny→blocklist precedence
// and the users.cdb record lookup.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CdbImage } from '../../../core/cdb/read.ts';
import type { UserRecord } from '../../../core/cdb/records.ts';
import type { ProfileRow } from '../../../core/store/tables/users.ts';

import {
  decideDomainAccess,
  findMatchingOwnRules,
  lookupBlocklistMask,
  lookupUserRecord,
} from '../../../core/cdb/decide.ts';
import { parseCdbImage } from '../../../core/cdb/read.ts';
import {
  buildCategoryMask,
  encodeUserRecord,
} from '../../../core/cdb/records.ts';
import { buildCdbImage, type CdbEntry } from '../../../core/cdb/write.ts';
import { blkEntry } from '../../helpers.ts';

const ADS = buildCategoryMask(['ads']);
const THREAT = buildCategoryMask(['threat']);
const GAMBLING = buildCategoryMask(['gambling']);

const img = (entries: CdbEntry[]): CdbImage =>
  parseCdbImage(buildCdbImage(entries));

void test('lookupBlocklistMask: exact hit unions both bytes', () => {
  const cdb = img([blkEntry('doubleclick.net', ADS, THREAT)]);
  assert.equal(lookupBlocklistMask(cdb, 'doubleclick.net'), ADS | THREAT);
});

void test('lookupBlocklistMask: ancestor hit contributes its below byte only', () => {
  const cdb = img([blkEntry('example.com', ADS, THREAT)]);
  // the ancestor's exact byte never reaches a descendant
  assert.equal(lookupBlocklistMask(cdb, 'www.example.com'), THREAT);
  assert.equal(lookupBlocklistMask(cdb, 'a.b.example.com'), THREAT);
});

void test('lookupBlocklistMask: the first ancestor hit wins', () => {
  const cdb = img([
    blkEntry('example.com', 0, ADS),
    blkEntry('www.example.com', 0, THREAT),
  ]);
  assert.equal(lookupBlocklistMask(cdb, 'a.www.example.com'), THREAT);
  assert.equal(lookupBlocklistMask(cdb, 'b.example.com'), ADS);
});

void test('lookupBlocklistMask: no hit anywhere → 0', () => {
  const cdb = img([blkEntry('example.com', ADS, THREAT)]);
  assert.equal(lookupBlocklistMask(cdb, 'other.org'), 0);
  assert.equal(lookupBlocklistMask(cdb, 'notexample.com'), 0);
  assert.equal(lookupBlocklistMask(img([]), 'example.com'), 0);
});

const RULES = [
  { action: 'allow' as const, below: false, name: 'exact.com' },
  { action: 'deny' as const, below: true, name: 'sub.example.com' },
];

void test('findMatchingOwnRules: exact kind matches the name only', () => {
  assert.deepEqual(findMatchingOwnRules(RULES, 'exact.com'), [RULES[0]]);
  assert.deepEqual(findMatchingOwnRules(RULES, 'www.exact.com'), []);
});

void test('findMatchingOwnRules: below kind matches name and descendants', () => {
  assert.deepEqual(findMatchingOwnRules(RULES, 'sub.example.com'), [RULES[1]]);
  assert.deepEqual(findMatchingOwnRules(RULES, 'a.sub.example.com'), [
    RULES[1],
  ]);
  // ancestors and lookalike suffixes do not match
  assert.deepEqual(findMatchingOwnRules(RULES, 'example.com'), []);
  assert.deepEqual(findMatchingOwnRules(RULES, 'sub.example.com.evil.org'), []);
});

const rec = (over: Partial<UserRecord> = {}): UserRecord => ({
  accountLimit: 0,
  acct: 'a1x',
  categories: buildCategoryMask(['ads', 'threat']),
  debugUntil: 0,
  ownRules: [],
  profile: 'default',
  statsOff: false,
  threatlogOff: false,
  user: 'a1x_liisa',
  userLimit: 0,
  ...over,
});

void test('decideDomainAccess: blocklist categories intersect the profile set', () => {
  const block = img([blkEntry('ads.example.com', ADS, 0)]);
  const d = decideDomainAccess(rec(), block, 'ads.example.com');
  assert.equal(d.blocked, true);
  assert.deepEqual(d.blockCategories, ['ads']);
  assert.deepEqual(d.matchedCategories, ['ads']);
  // a profile with no categories is never blocklist-blocked, but the
  // name's categories still report
  const none = decideDomainAccess(
    rec({ categories: 0, profile: 'none' }),
    block,
    'ads.example.com',
  );
  assert.equal(none.blocked, false);
  assert.deepEqual(none.blockCategories, ['ads']);
  assert.deepEqual(none.matchedCategories, []);
  // a category outside the profile set does not match
  const gamble = decideDomainAccess(
    rec(),
    img([blkEntry('bet.example.com', GAMBLING, 0)]),
    'bet.example.com',
  );
  assert.equal(gamble.blocked, false);
  assert.deepEqual(gamble.blockCategories, ['gambling']);
  assert.deepEqual(gamble.matchedCategories, []);
});

void test('decideDomainAccess: own allow beats deny and blocklist', () => {
  const block = img([blkEntry('both.example.com', ADS, 0)]);
  const d = decideDomainAccess(
    rec({
      ownRules: [
        { action: 'allow', below: false, name: 'both.example.com' },
        { action: 'deny', below: false, name: 'both.example.com' },
      ],
    }),
    block,
    'both.example.com',
  );
  assert.equal(d.blocked, false);
  assert.deepEqual(
    d.ownAllow.map((r) => r.action),
    ['allow'],
  );
  assert.deepEqual(
    d.ownDeny.map((r) => r.action),
    ['deny'],
  );
});

void test('decideDomainAccess: own deny beats blocklist, allow wins outright', () => {
  const block = img([blkEntry('deny.example.com', ADS, 0)]);
  const denied = decideDomainAccess(
    rec({
      ownRules: [{ action: 'deny', below: true, name: 'deny.example.com' }],
    }),
    block,
    'www.deny.example.com',
  );
  assert.equal(denied.blocked, true);
  const allowed = decideDomainAccess(
    rec({
      ownRules: [{ action: 'allow', below: true, name: 'deny.example.com' }],
    }),
    block,
    'www.deny.example.com',
  );
  assert.equal(allowed.blocked, false);
  assert.equal(allowed.ownAllow.length, 1);
});

void test('decideDomainAccess: clean name is allowed', () => {
  const d = decideDomainAccess(rec(), img([]), 'example.org');
  assert.equal(d.blocked, false);
  assert.deepEqual(d.blockCategories, []);
  assert.deepEqual(d.matchedCategories, []);
  assert.deepEqual(d.ownAllow, []);
  assert.deepEqual(d.ownDeny, []);
});

const ROW: ProfileRow = {
  acct: 'a1x',
  dl: 'd1',
  profile: 'default',
  sni: 's1.example.com',
  statsOff: false,
  threatlogOff: false,
  user: 'a1x_liisa',
};

const userEntry = (key: string, r: UserRecord): CdbEntry => ({
  key: Buffer.from(key, 'utf8'),
  value: encodeUserRecord(r),
});

void test('lookupUserRecord: sni key only, lowercase, miss, mismatch', () => {
  const mine = rec();
  const other = rec({ profile: 'kids', user: 'b2y_anna' });
  const cdb = img([
    userEntry('s1.example.com', mine),
    // path-keyed records exist in older bundles but are never
    // consulted — the SNI is the only credential key since roadmap 4f
    userEntry('/p1', other),
    userEntry('/taken', mine),
    userEntry('taken.example.com', other),
  ]);
  assert.deepEqual(lookupUserRecord(cdb, ROW), mine);
  // the row's sni may carry uppercase — the lookup lowercases like the
  // generator's write
  assert.deepEqual(
    lookupUserRecord(cdb, { ...ROW, sni: 'S1.Example.com' }),
    mine,
  );
  // no sni key → null — stray keys ('/p1', '/taken') are never consulted
  assert.equal(
    lookupUserRecord(cdb, { ...ROW, sni: 'nope.example.com' }),
    null,
  );
  // a key whose record names a different user+profile is skipped
  assert.equal(
    lookupUserRecord(cdb, { ...ROW, sni: 'taken.example.com' }),
    null,
  );
});
