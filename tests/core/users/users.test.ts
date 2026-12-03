// Tests for core/users/users.ts — the typed show-* reads (incl.
// getProfile, was core/profiles/profiles.ts) and the store readers
// (the store is the only data source since C2-2). A user is always
// the (account, user) pair — the readers take the two as separate
// arguments.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  getProfile,
  getUser,
  listAccountUsers,
  listUsers,
  profileRefsOf,
  requireStoreUser,
  storeAccountUsers,
  storeProfileRefs,
  storeProfileRow,
  storeProfiles,
} from '../../../core/users/users.ts';
import {
  ACCTS_C3Z,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  makeCtx,
  seedStore,
} from '../../helpers.ts';

void test('FIXTURE carries split user names', () => {
  // the fixture rows pin the bare user names the pair model expects
  assert.deepEqual(
    FIXTURE.profiles.map((p) => `${p.acct}/${p.user}/${p.profile}`),
    [
      'a1x/liisa/default',
      'a1x/liisa/kids',
      'a1x/matti/default',
      'b2y/anna/default',
    ],
  );
});

// ---------- typed read functions (core/commands split, step 1) ----------

void test('listUsers returns rows with resolved limits in file order', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(listUsers(ctx), [
    {
      account: 'a1x',
      accountLimit: '500',
      profile: 'default',
      user: 'liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      profile: 'kids',
      user: 'liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      profile: 'default',
      user: 'matti',
      userLimit: undefined,
    },
    {
      account: 'b2y',
      accountLimit: undefined,
      profile: 'default',
      user: 'anna',
      userLimit: '0',
    },
  ]);
});

void test('getUser returns account, limits and profiles', () => {
  const { ctx } = fixtureCtx();
  const d = getUser(ctx, 'a1x', 'liisa');
  assert.deepEqual(d, {
    account: 'a1x',
    accountLimit: '500',
    profiles: [{ profile: 'default' }, { profile: 'kids' }],
    user: 'liisa',
    userLimit: '100',
  });
  // matti: no per-user limit, shared account limit applies
  const m = getUser(ctx, 'a1x', 'matti');
  assert.equal(m.userLimit, undefined);
  assert.equal(m.accountLimit, '500');
});

void test('getUser throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getUser(ctx, 'a1x', 'ghost'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: a1x/ghost');
      return true;
    },
  );
  // a valid name under the wrong account is just a missing pair
  assert.throws(
    () => getUser(ctx, 'b2y', 'liisa'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: b2y/liisa');
      return true;
    },
  );
});

void test('listAccountUsers returns one entry per user with nested profiles', () => {
  const { ctx } = fixtureCtx();
  // liisa's two profile rows group into one entry; matti has one
  assert.deepEqual(listAccountUsers(ctx, 'a1x'), [
    {
      account: 'a1x',
      accountLimit: '500',
      profiles: [{ profile: 'default' }, { profile: 'kids' }],
      user: 'liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      profiles: [{ profile: 'default' }],
      user: 'matti',
      userLimit: undefined,
    },
  ]);
  // b2y: no shared limit, anna's own limit is '0'
  assert.deepEqual(listAccountUsers(ctx, 'b2y'), [
    {
      account: 'b2y',
      accountLimit: undefined,
      profiles: [{ profile: 'default' }],
      user: 'anna',
      userLimit: '0',
    },
  ]);
});

void test('listAccountUsers throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => listAccountUsers(ctx, 'none'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'unknown account: none');
      return true;
    },
  );
  assert.throws(
    () => listAccountUsers(ctx, 'A1x'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'invalid account ID: A1x');
      return true;
    },
  );
});

void test('listAccountUsers returns an empty list for a user-less account', () => {
  const { ctx } = fixtureCtx({ rows: { accounts: ACCTS_C3Z } });
  assert.deepEqual(listAccountUsers(ctx, 'c3z'), []);
});

void test('getProfile returns the install fields', () => {
  const { ctx } = fixtureCtx();
  const d = getProfile(ctx, 'a1x', 'liisa', 'kids');
  assert.deepEqual(d, {
    account: 'a1x',
    dlPath: 'p-bbbbbbbbbbbbbbbb',
    dohUrl: 'https://bbbbbbbbbbbbbbbb.example.com/dns-query',
    domain: 'example.com',
    dotName: 'bbbbbbbbbbbbbbbb.example.com',
    profile: 'kids',
    user: 'liisa',
  });
});

void test('getProfile throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getProfile(ctx, 'a1x', 'liisa', 'nope'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'profile not found: a1x/liisa/nope');
      return true;
    },
  );
  // an unknown user is 'profile not found', like the bash row grep
  assert.throws(
    () => getProfile(ctx, 'a1x', 'ghost', 'p'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'profile not found: a1x/ghost/p');
      return true;
    },
  );
});

void test('getProfile reads DOMAIN from config.env', () => {
  // no config.env → empty domain, the rest still resolves
  const { ctx } = makeCtx({});
  seedStore(ctx); // the profile row lives in the store since b3-1
  const d = getProfile(ctx, 'a1x', 'liisa', 'kids');
  assert.equal(d.domain, '');
});

// ---------- store readers (roadmap 2 b3-1) ----------

const profRow = (user: string, acct: string) => ({
  acct,
  dl: 'd',
  profile: 'default',
  sni: 's',
  statsOff: false,
  threatlogOff: false,
  user,
});

void test('storeProfiles returns profile rows in seq order', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(
    storeProfiles(ctx).map((p) => `${p.acct}/${p.user}/${p.profile}`),
    [
      'a1x/liisa/default',
      'a1x/liisa/kids',
      'a1x/matti/default',
      'b2y/anna/default',
    ],
  );
  assert.deepEqual(
    storeProfiles(ctx, 'a1x', 'liisa').map((p) => p.profile),
    ['default', 'kids'],
  );
  // seq order, not id order: b2y seeds before a1x here
  const { ctx: ctx2 } = makeCtx({});
  seedStore(
    ctx2,
    fixtureRows({
      profiles: [profRow('anna', 'b2y'), profRow('liisa', 'a1x')],
    }),
  );
  assert.deepEqual(
    storeProfiles(ctx2).map((p) => `${p.acct}/${p.user}`),
    ['b2y/anna', 'a1x/liisa'],
  );
  // a missing store degrades to an empty set
  const { ctx: ctx3 } = makeCtx({});
  assert.deepEqual(storeProfiles(ctx3), []);
  assert.deepEqual(storeProfiles(ctx3, 'a1x', 'liisa'), []);
});

void test('storeProfileRow returns the row or null', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(storeProfileRow(ctx, 'a1x', 'liisa', 'kids'), {
    acct: 'a1x',
    dl: 'p-bbbbbbbbbbbbbbbb',
    profile: 'kids',
    sni: 'bbbbbbbbbbbbbbbb.example.com',
    statsOff: false,
    threatlogOff: false,
    user: 'liisa',
  });
  assert.equal(storeProfileRow(ctx, 'a1x', 'liisa', 'nope'), null);
  assert.equal(storeProfileRow(ctx, 'a1x', 'ghost', 'default'), null);
  const { ctx: ctx2 } = makeCtx({});
  assert.equal(storeProfileRow(ctx2, 'a1x', 'liisa', 'kids'), null);
});

void test("storeAccountUsers lists an account's users sorted", () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(storeAccountUsers(ctx, 'a1x'), ['liisa', 'matti']);
  assert.deepEqual(storeAccountUsers(ctx, 'b2y'), ['anna']);
  assert.deepEqual(storeAccountUsers(ctx, 'none'), []);
  const { ctx: ctx2 } = makeCtx({});
  assert.deepEqual(storeAccountUsers(ctx2, 'a1x'), []);
  // a user="" row drops like accountUsers' [^"]+
  const { ctx: ctx3 } = makeCtx({});
  seedStore(
    ctx3,
    fixtureRows({
      profiles: [{ ...profRow('', 'a1x'), profile: 'default' }],
    }),
  );
  assert.deepEqual(storeAccountUsers(ctx3, 'a1x'), []);
});

void test('profileRefsOf/storeProfileRefs drop empty fields', () => {
  // the old userProfilePairs/luaFields greps needed [^"]+ — a row with
  // user="" or profile="" produced no pair; the store rows themselves still list
  const { ctx } = makeCtx({});
  seedStore(
    ctx,
    fixtureRows({
      profiles: [
        { ...profRow('liisa', 'a1x'), profile: 'default' },
        { ...profRow('liisa', 'a1x'), profile: 'kids' },
        { ...profRow('liisa', 'a1x'), profile: '' },
        { ...profRow('', 'b2y'), profile: 'default' },
      ],
    }),
  );
  const want = [
    { acct: 'a1x', profile: 'default', user: 'liisa' },
    { acct: 'a1x', profile: 'kids', user: 'liisa' },
  ];
  assert.deepEqual(profileRefsOf(storeProfiles(ctx)), want);
  assert.deepEqual(storeProfileRefs(ctx), want);
  assert.equal(storeProfiles(ctx).length, 4);
});

void test('requireStoreUser returns the pair or reports missing', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(requireStoreUser(ctx, 'a1x', 'liisa'), {
    acct: 'a1x',
    user: 'liisa',
  });
  assert.throws(
    () => requireStoreUser(ctx, 'a1x', 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: a1x/ghost');
      return true;
    },
  );
  // the pair is exact: liisa under b2y does not exist
  assert.throws(
    () => requireStoreUser(ctx, 'b2y', 'liisa'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: b2y/liisa');
      return true;
    },
  );
  // a missing store reads as no users — the existence check reports
  // not-found like the empty file did
  const { ctx: ctx3 } = makeCtx({});
  assert.throws(
    () => requireStoreUser(ctx3, 'a1x', 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: a1x/ghost');
      return true;
    },
  );
});
