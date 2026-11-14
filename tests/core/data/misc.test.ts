// Tests for core/data/accounts.ts and core/data/limits.ts + debug.ts —
// the grep/sed read patterns of show-account.sh:9-14, show-accounts.sh:10-14
// and rate-limit.sh:19-21,28.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { accountIds, findAccount } from '../../../core/data/accounts.ts';
import { parseDebugLua } from '../../../core/data/debug.ts';
import { limitValue, parseLimitsLua } from '../../../core/data/limits.ts';
import { FIXTURE } from '../../helpers.ts';

void test('accountIds', () => {
  assert.deepEqual(accountIds(FIXTURE.accountsLua), ['a1x', 'b2y']);
  assert.deepEqual(accountIds('return {}\n'), []);
  // duplicates preserved, like grep -oP output order
  assert.deepEqual(
    accountIds(
      '{ id="x", contact="c", max_users=1, max_profiles=2 },\n{ id="x", contact="c2", max_users=3, max_profiles=4 },',
    ),
    ['x', 'x'],
  );
});

void test('findAccount', () => {
  const f = findAccount(FIXTURE.accountsLua, 'a1x');
  assert.deepEqual(f, {
    contact: 'a1x@example.com',
    maxProfiles: '20',
    maxUsers: '5',
  });
  assert.equal(findAccount(FIXTURE.accountsLua, 'none'), null);
  // id="a1" must not match id="a1x" (the closing quote anchors it)
  assert.equal(findAccount(FIXTURE.accountsLua, 'a1'), null);
});

void test('parseLimitsLua', () => {
  const l = parseLimitsLua(FIXTURE.limitsLua);
  assert.equal(l.get('a1x_liisa'), '100');
  assert.equal(l.get('@a1x'), '500');
  assert.equal(l.get('_ip'), '50');
  assert.equal(l.get('b2y_anna'), '0');
  assert.equal(l.has('missing'), false);
});

void test('parseLimitsLua edge shapes (rate-limit.sh:19-21 sed)', () => {
  const l = parseLimitsLua(
    [
      'return {',
      '  spaced   =   42,', // spaces around = allowed
      'no_comma = 7', // missing comma → ignored
      'bad = x,', // non-digit value → ignored
      'empty = ,', // empty value captured as ''
      '  ["@acct9"] = 9,', // account form
      '  ["@bad_name"] = 1,', // underscore NOT allowed in @ form → ignored
      'Upper = 3,', // uppercase key → ignored by [a-z0-9_]*
      '}',
    ].join('\n'),
  );
  assert.equal(l.get('spaced'), '42');
  assert.equal(l.has('no_comma'), false);
  assert.equal(l.has('bad'), false);
  assert.equal(l.get('empty'), '');
  assert.equal(l.get('@acct9'), '9');
  assert.equal(l.has('@bad_name'), false);
  assert.equal(l.has('Upper'), false);
});

void test('limitValue', () => {
  const l = parseLimitsLua(FIXTURE.limitsLua);
  assert.equal(limitValue(l, 'a1x_liisa'), '100');
  assert.equal(limitValue(l, '@a1x'), '500');
  assert.equal(limitValue(l, 'b2y_anna'), '0'); // "0" is a value, not "no limit"
  assert.equal(limitValue(l, 'missing'), undefined);
  const empty = parseLimitsLua('k = ,\n');
  assert.equal(limitValue(empty, 'k'), undefined); // '' → no limit
});

void test('parseDebugLua', () => {
  const m = parseDebugLua(FIXTURE.debugLua);
  assert.equal(m.get('a1x_liisa'), 1893456000);
  assert.equal(m.has('other'), false);
  // leading whitespace and the exact ' = ' separator (debug-user.sh:28)
  const m2 = parseDebugLua('return {\n\t["u1"] = 5,\n  ["u2"]  = 6,\n}\n');
  assert.equal(m2.get('u1'), 5);
  assert.equal(m2.has('u2'), false); // two spaces before = rejected
});
