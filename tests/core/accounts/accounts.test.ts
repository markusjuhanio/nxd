// Tests for core/accounts/accounts.ts — the grep/sed read patterns of
// show-account.sh:9-14, show-accounts.sh:10-14 and the S5 writers.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  accountIds,
  appendAccountRow,
  findAccount,
  setQuotaLimits,
} from '../../../core/accounts/accounts.ts';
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

void test('setQuotaLimits / appendAccountRow', () => {
  const q = setQuotaLimits(FIXTURE.accountsLua, 'a1x', '9', '30');
  assert.ok(
    q.includes(
      'id="a1x", contact="a1x@example.com", max_users=9, max_profiles=30',
    ),
  );
  assert.ok(
    q.includes(
      'id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10',
    ),
  );
  // appendAccountRow: drop last line, append unindented row + '}'
  const a = appendAccountRow(FIXTURE.accountsLua, 'c3z', 'c@example.com');
  assert.equal(
    a,
    'return {\n  { id="a1x", contact="a1x@example.com", max_users=5, max_profiles=20 },\n  { id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10 },\n{ id="c3z", contact="c@example.com", max_users=5, max_profiles=20 },\n}\n',
  );
  // empty file: $d is a no-op, row + brace appended
  assert.equal(
    appendAccountRow('', 'x1', 'x@e.com'),
    '{ id="x1", contact="x@e.com", max_users=5, max_profiles=20 },\n}\n',
  );
});
