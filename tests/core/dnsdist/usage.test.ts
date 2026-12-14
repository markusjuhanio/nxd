// Tests for core/dnsdist/usage.ts — getUsage returns data and throws
// typed errors; the printed text is pinned by
// tests/commands/users/usage.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ProfileRow } from '../../../core/store/tables/users.ts';

import { getUsage } from '../../../core/dnsdist/usage.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, fixtureRows, seedStore } from '../../helpers.ts';

const STATS = {
  '2026-11-14':
    'a1x/liisa/default 1000 100 10\n' +
    'a1x/liisa/kids 500 50 5\n' +
    'a1x/matti/default 999 99 9\n' +
    'b2y/anna/default 250 25\n' +
    '_all 2000 300 30\n',
};

void test('getUsage aggregates accounts, rows, limits and total', () => {
  const { ctx } = fixtureCtx({ ratelimitStats: 'ip=10\nu1=5\n', stats: STATS });
  const d = getUsage(ctx, 1);
  assert.equal(d.days, 1);
  assert.equal(d.firstDay, '2026-11-14');
  assert.equal(d.windowStart, '2026-11-14'); // FIXTURE_NOW day, days-1 = 0
  assert.deepEqual(d.total, { blocked: 300, queries: 2000, threats: 30 });
  assert.deepEqual(d.accounts, [
    {
      account: 'a1x',
      blocked: 249,
      queries: 2499,
      rows: [
        {
          blocked: 100,
          key: 'a1x/liisa/default',
          queries: 1000,
          statsOff: false,
          threats: 10,
        },
        {
          blocked: 50,
          key: 'a1x/liisa/kids',
          queries: 500,
          statsOff: false,
          threats: 5,
        },
        {
          blocked: 99,
          key: 'a1x/matti/default',
          queries: 999,
          statsOff: true,
          threats: 9,
        },
      ],
      threats: 24,
    },
    {
      account: 'b2y',
      blocked: 25,
      queries: 250,
      rows: [
        {
          blocked: 25,
          key: 'b2y/anna/default',
          queries: 250,
          statsOff: false,
          threats: 0,
        },
      ],
      threats: 0,
    },
  ]);
  assert.equal(d.limits.ip + d.limits.user, 15);
  // a stats key with no profile row counts in _all only, not in accounts
  assert.equal(d.accounts.length, 2);
});

void test('getUsage maps a missing/empty acct to "unknown"', () => {
  // acct="" rows bucket under 'unknown' — seed the store directly
  const row = (user: string): ProfileRow => ({
    acct: '',
    dl: 'd',
    profile: 'default',
    sni: 's',
    statsOff: false,
    threatlogOff: false,
    user,
  });
  const { ctx } = fixtureCtx({
    stats: { '2026-11-14': 'u1/default 10 1\nu2/default 20 2\n_all 30 3\n' },
  });
  seedStore(ctx, fixtureRows({ profiles: [row('u1'), row('u2')] }));
  const d = getUsage(ctx, 1);
  assert.equal(d.accounts.length, 1);
  assert.equal(d.accounts[0]?.account, 'unknown');
  assert.equal(d.accounts[0]?.rows.length, 2);
});

void test('getUsage firstDay and no-data', () => {
  // oldest existing file wins, even with a bigger window
  const { ctx } = fixtureCtx({
    stats: { '2026-11-12': '_all 1 0\n', '2026-11-14': '_all 2 0\n' },
  });
  assert.equal(getUsage(ctx, 7).firstDay, '2026-11-12');
  // full window would start 6 days before FIXTURE_NOW (2026-11-14)
  assert.equal(getUsage(ctx, 7).windowStart, '2026-11-08');
  // no stats files at all → null
  const { ctx: bare } = fixtureCtx();
  assert.equal(getUsage(bare, 1).firstDay, null);
});

void test('getUsage rejects non-integer/under-1 days', () => {
  const { ctx } = fixtureCtx();
  for (const bad of [0, -1, 1.5]) {
    assert.throws(
      () => getUsage(ctx, bad),
      (err) => {
        assert.ok(err instanceof NxdError);
        assert.equal(err.kind, 'invalid');
        assert.equal(err.message, 'days must be a number, at least 1');
        return true;
      },
    );
  }
});

void test('getUsage scopes to one account', () => {
  const { ctx } = fixtureCtx({
    ratelimitStats: 'ip=10\na1x/liisa/default=5\nb2y/anna/default=7\n',
    stats: STATS,
  });
  const d = getUsage(ctx, 1, 'a1x');
  assert.equal(d.accounts.length, 1);
  assert.equal(d.accounts[0]?.account, 'a1x');
  assert.equal(d.accounts[0]?.queries, 2499);
  // the scoped total is the account's sums, not _all (2000/300/30)
  assert.deepEqual(d.total, { blocked: 249, queries: 2499, threats: 24 });
  // limits keep only this account's entries; ip zeroed, user summed
  assert.equal(d.limits.ip, 0);
  assert.equal(d.limits.user, 5);
  assert.deepEqual(d.limits.entries, [
    { key: 'a1x/liisa/default', value: '5' },
  ]);
});

void test('getUsage scoped total includes stats of deleted profiles', () => {
  const { ctx } = fixtureCtx({
    stats: {
      '2026-11-14':
        'a1x/liisa/default 100 10 2\n' +
        'a1x/gone/default 900 90 8\n' +
        '_all 1250 125 12\n',
    },
  });
  const d = getUsage(ctx, 1, 'a1x');
  // 'a1x/gone' has no store row — absent from accounts but inside total
  assert.equal(d.accounts[0]?.queries, 100);
  assert.deepEqual(d.total, { blocked: 100, queries: 1000, threats: 10 });
});

void test('getUsage with an unknown account returns empty data', () => {
  const { ctx } = fixtureCtx({ stats: STATS });
  const d = getUsage(ctx, 1, 'zz');
  assert.deepEqual(d.accounts, []);
  assert.deepEqual(d.total, { blocked: 0, queries: 0, threats: 0 });
  assert.equal(d.limits.ip + d.limits.user, 0);
  assert.deepEqual(d.limits.entries, []);
});

void test('getUsage rejects an empty accountId', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getUsage(ctx, 1, ''),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'accountId must be a non-empty string');
      return true;
    },
  );
});
