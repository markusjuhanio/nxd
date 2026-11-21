// Tests for core/cdb/decide.ts — the bundle's domain decision shared
// by why, the compare script and stage-C dnsdist: the two-lookup
// blocklist mask, own-rule matching, allow→deny→blocklist precedence
// and the users.cdb record lookup.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CdbImage } from '../../../core/cdb/read.ts';
import type { UserRecord } from '../../../core/cdb/records.ts';
import type { ProfileRow } from '../../../core/store/import.ts';

import {
  blocklistMask,
  domainDecision,
  ownRuleMatches,
  userRecordFor,
} from '../../../core/cdb/decide.ts';
import { openCdb } from '../../../core/cdb/read.ts';
import { categoryMask, encodeUserRecord } from '../../../core/cdb/records.ts';
import { buildCdb, type CdbEntry } from '../../../core/cdb/write.ts';
import { blkEntry } from '../../helpers.ts';

const ADS = categoryMask(['ads']);
const THREAT = categoryMask(['threat']);
const GAMBLING = categoryMask(['gambling']);

const img = (entries: CdbEntry[]): CdbImage => openCdb(buildCdb(entries));

void test('blocklistMask: exact hit unions both bytes', () => {
  const cdb = img([blkEntry('doubleclick.net', ADS, THREAT)]);
  assert.equal(blocklistMask(cdb, 'doubleclick.net'), ADS | THREAT);
});

void test('blocklistMask: ancestor hit contributes its below byte only', () => {
  const cdb = img([blkEntry('example.com', ADS, THREAT)]);
  // the ancestor's exact byte never reaches a descendant
  assert.equal(blocklistMask(cdb, 'www.example.com'), THREAT);
  assert.equal(blocklistMask(cdb, 'a.b.example.com'), THREAT);
});

void test('blocklistMask: the first ancestor hit wins', () => {
  const cdb = img([
    blkEntry('example.com', 0, ADS),
    blkEntry('www.example.com', 0, THREAT),
  ]);
  assert.equal(blocklistMask(cdb, 'a.www.example.com'), THREAT);
  assert.equal(blocklistMask(cdb, 'b.example.com'), ADS);
});

void test('blocklistMask: no hit anywhere → 0', () => {
  const cdb = img([blkEntry('example.com', ADS, THREAT)]);
  assert.equal(blocklistMask(cdb, 'other.org'), 0);
  assert.equal(blocklistMask(cdb, 'notexample.com'), 0);
  assert.equal(blocklistMask(img([]), 'example.com'), 0);
});

const RULES = [
  { action: 'allow' as const, below: false, name: 'exact.com' },
  { action: 'deny' as const, below: true, name: 'sub.example.com' },
];

void test('ownRuleMatches: exact kind matches the name only', () => {
  assert.deepEqual(ownRuleMatches(RULES, 'exact.com'), [RULES[0]]);
  assert.deepEqual(ownRuleMatches(RULES, 'www.exact.com'), []);
});

void test('ownRuleMatches: below kind matches name and descendants', () => {
  assert.deepEqual(ownRuleMatches(RULES, 'sub.example.com'), [RULES[1]]);
  assert.deepEqual(ownRuleMatches(RULES, 'a.sub.example.com'), [RULES[1]]);
  // ancestors and lookalike suffixes do not match
  assert.deepEqual(ownRuleMatches(RULES, 'example.com'), []);
  assert.deepEqual(ownRuleMatches(RULES, 'sub.example.com.evil.org'), []);
});

const rec = (over: Partial<UserRecord> = {}): UserRecord => ({
  accountLimit: 0,
  acct: 'a1x',
  categories: categoryMask(['ads', 'threat']),
  debugUntil: 0,
  ownRules: [],
  profile: 'default',
  profileNo: 0,
  statsOff: false,
  user: 'a1x_liisa',
  userLimit: 0,
  ...over,
});

void test('domainDecision: blocklist categories intersect the profile set', () => {
  const block = img([blkEntry('ads.example.com', ADS, 0)]);
  const d = domainDecision(rec(), block, 'ads.example.com');
  assert.equal(d.blocked, true);
  assert.deepEqual(d.blockCategories, ['ads']);
  assert.deepEqual(d.matchedCategories, ['ads']);
  // a profile with no categories is never blocklist-blocked, but the
  // name's categories still report
  const none = domainDecision(
    rec({ categories: 0, profile: 'none' }),
    block,
    'ads.example.com',
  );
  assert.equal(none.blocked, false);
  assert.deepEqual(none.blockCategories, ['ads']);
  assert.deepEqual(none.matchedCategories, []);
  // a category outside the profile set does not match
  const gamble = domainDecision(
    rec(),
    img([blkEntry('bet.example.com', GAMBLING, 0)]),
    'bet.example.com',
  );
  assert.equal(gamble.blocked, false);
  assert.deepEqual(gamble.blockCategories, ['gambling']);
  assert.deepEqual(gamble.matchedCategories, []);
});

void test('domainDecision: own allow beats deny and blocklist', () => {
  const block = img([blkEntry('both.example.com', ADS, 0)]);
  const d = domainDecision(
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

void test('domainDecision: own deny beats blocklist, allow wins outright', () => {
  const block = img([blkEntry('deny.example.com', ADS, 0)]);
  const denied = domainDecision(
    rec({
      ownRules: [{ action: 'deny', below: true, name: 'deny.example.com' }],
    }),
    block,
    'www.deny.example.com',
  );
  assert.equal(denied.blocked, true);
  const allowed = domainDecision(
    rec({
      ownRules: [{ action: 'allow', below: true, name: 'deny.example.com' }],
    }),
    block,
    'www.deny.example.com',
  );
  assert.equal(allowed.blocked, false);
  assert.equal(allowed.ownAllow.length, 1);
});

void test('domainDecision: clean name is allowed', () => {
  const d = domainDecision(rec(), img([]), 'example.org');
  assert.equal(d.blocked, false);
  assert.deepEqual(d.blockCategories, []);
  assert.deepEqual(d.matchedCategories, []);
  assert.deepEqual(d.ownAllow, []);
  assert.deepEqual(d.ownDeny, []);
});

const ROW: ProfileRow = {
  acct: 'a1x',
  dl: 'd1',
  ecs: '10.200.1.1/32',
  path: '/p1',
  profile: 'default',
  sni: 's1.example.com',
  statsOff: false,
  user: 'a1x_liisa',
};

const userEntry = (key: string, r: UserRecord): CdbEntry => ({
  key: Buffer.from(key, 'utf8'),
  value: encodeUserRecord(r),
});

void test('userRecordFor: path hit, sni fallback, miss, mismatch', () => {
  const mine = rec();
  const other = rec({ profile: 'kids', user: 'b2y_anna' });
  const cdb = img([
    userEntry('/p1', mine),
    userEntry('s1.example.com', mine),
    userEntry('/taken', other),
  ]);
  assert.deepEqual(userRecordFor(cdb, ROW), mine);
  // the DoH path misses → the DoT SNI key answers (row sni may carry
  // uppercase; the key lookup lowercases like the generator's write)
  assert.deepEqual(
    userRecordFor(cdb, { ...ROW, path: '/nope', sni: 'S1.Example.com' }),
    mine,
  );
  // neither key present → null
  assert.equal(
    userRecordFor(cdb, { ...ROW, path: '/nope', sni: 'nope.example.com' }),
    null,
  );
  // a key whose record names a different user+profile is skipped —
  // here the path key holds another user's record and the sni key is
  // absent, so the fallback finds nothing
  assert.equal(
    userRecordFor(cdb, { ...ROW, path: '/taken', sni: 'nope.example.com' }),
    null,
  );
  // …but a mismatched path falls through to a matching sni record
  const mixed = img([
    userEntry('/p1', other),
    userEntry('s1.example.com', mine),
  ]);
  assert.deepEqual(userRecordFor(mixed, ROW), mine);
});
