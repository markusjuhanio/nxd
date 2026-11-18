// Tests for core/accounts/accounts.ts — the grep/sed read patterns of
// show-account.sh:9-14, show-accounts.sh:10-14 and the S5 writers.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  accountIds,
  appendAccountRow,
  findAccount,
  getAccount,
  listAccounts,
  setQuotaLimits,
} from '../../../core/accounts/accounts.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { FIXTURE, fixtureCtx, makeCtx } from '../../helpers.ts';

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

// ---------- typed read functions (core/commands split, step 1) ----------

void test('listAccounts returns summaries in accountIds order', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(listAccounts(ctx), [
    {
      account: 'a1x',
      contact: 'a1x@example.com',
      limit: '500',
      maxProfiles: '20',
      maxUsers: '5',
      profileCount: 3,
      userCount: 2,
    },
    {
      account: 'b2y',
      contact: 'b2y@example.com',
      limit: undefined,
      maxProfiles: '10',
      maxUsers: '3',
      profileCount: 1,
      userCount: 1,
    },
  ]);
});

void test('getAccount returns the summary and per-row details', () => {
  const { ctx } = fixtureCtx();
  const d = getAccount(ctx, 'a1x');
  assert.equal(d.account, 'a1x');
  assert.equal(d.contact, 'a1x@example.com');
  assert.equal(d.limit, '500');
  assert.deepEqual(
    {
      maxP: d.maxProfiles,
      maxU: d.maxUsers,
      p: d.profileCount,
      u: d.userCount,
    },
    { maxP: '20', maxU: '5', p: 3, u: 2 },
  );
  assert.deepEqual(d.rows, [
    {
      ecs: '10.200.1.1/32',
      profile: 'default',
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      ecs: '10.200.1.2/32',
      profile: 'kids',
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      ecs: '10.200.2.1/32',
      profile: 'default',
      user: 'a1x_matti',
      userLimit: undefined,
    },
  ]);
});

void test('getAccount throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getAccount(ctx, 'Bad'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'account must be a-z0-9');
      return true;
    },
  );
  assert.throws(
    () => getAccount(ctx, 'none'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'unknown account: none');
      return true;
    },
  );
  // no accounts.lua at all → same not-found
  const { ctx: bare } = makeCtx({ usersLua: FIXTURE.usersLua });
  assert.throws(() => getAccount(bare, 'a1x'), NxdError);
});
