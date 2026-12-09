// Tests for core/accounts/accounts.ts — the store-backed account reads
// (roadmap 2 b2-2: accounts.lua is retired, the accounts table is
// authoritative) behind show-account/show-accounts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getAccount, listAccounts } from '../../../core/accounts/accounts.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, makeCtx } from '../../helpers.ts';

// ---------- typed read functions (core/commands split, step 1) ----------

void test('listAccounts returns summaries in store order', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(listAccounts(ctx), [
    {
      account: 'a1x',
      contact: 'a1x@example.com',
      limit: '500',
      maxProfiles: '20',
      maxUsers: '5',
      partner: null,
      profileCount: 3,
      userCount: 2,
    },
    {
      account: 'b2y',
      contact: 'b2y@example.com',
      limit: undefined,
      maxProfiles: '10',
      maxUsers: '3',
      partner: null,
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
      profile: 'default',
      user: 'liisa',
      userLimit: '100',
    },
    {
      profile: 'kids',
      user: 'liisa',
      userLimit: '100',
    },
    {
      profile: 'default',
      user: 'matti',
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
      assert.equal(err.message, 'invalid account ID: Bad');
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
  // no store at all → same not-found (missing store reads as empty)
  const { ctx: bare } = makeCtx({});
  assert.throws(() => getAccount(bare, 'a1x'), NxdError);
});
