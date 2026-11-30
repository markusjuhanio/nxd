// Tests for core/users/users.ts — resolve-user semantics, the typed
// show-* reads (incl. getProfile, was core/profiles/profiles.ts) and
// the store readers (the store is the only data source since C2-2).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  getProfile,
  getUser,
  listUsers,
  profilePairsOf,
  requireStoreUser,
  resolveUser,
  storeAccountUsers,
  storeProfilePairs,
  storeProfileRow,
  storeProfiles,
} from '../../../core/users/users.ts';
import {
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  makeCtx,
  seedStore,
} from '../../helpers.ts';

void test('resolveUser', () => {
  const rows = FIXTURE.profiles;
  // full id passes through
  assert.deepEqual(resolveUser(rows, 'a1x_liisa'), {
    ok: true,
    user: 'a1x_liisa',
  });
  // unique short name resolves via <acct>_<name>
  assert.deepEqual(resolveUser(rows, 'liisa'), {
    ok: true,
    user: 'a1x_liisa',
  });
  assert.deepEqual(resolveUser(rows, 'anna'), {
    ok: true,
    user: 'b2y_anna',
  });
  // unknown name passes through unchanged (caller reports not found)
  assert.deepEqual(resolveUser(rows, 'ghost'), {
    ok: true,
    user: 'ghost',
  });
  // invalid charset rejected
  assert.deepEqual(resolveUser(rows, 'Liisa'), {
    message: 'invalid name: Liisa',
    ok: false,
  });
  assert.deepEqual(resolveUser(rows, 'a-b'), {
    message: 'invalid name: a-b',
    ok: false,
  });
});

void test('resolveUser ambiguity', () => {
  const rows = [profRow('a1x_sam', 'a1x'), profRow('b2y_sam', 'b2y')];
  const r = resolveUser(rows, 'sam');
  assert.equal(r.ok, false);
  assert.equal(
    r.message,
    'Several users named sam: a1x_sam b2y_sam. Use the full id.',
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
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      profile: 'kids',
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      profile: 'default',
      user: 'a1x_matti',
      userLimit: undefined,
    },
    {
      account: 'b2y',
      accountLimit: undefined,
      profile: 'default',
      user: 'b2y_anna',
      userLimit: '0',
    },
  ]);
});

void test('getUser returns account, limits and profiles', () => {
  const { ctx } = fixtureCtx();
  const d = getUser(ctx, 'liisa');
  assert.deepEqual(d, {
    account: 'a1x',
    accountLimit: '500',
    profiles: [{ profile: 'default' }, { profile: 'kids' }],
    user: 'a1x_liisa',
    userLimit: '100',
  });
  // matti: no per-user limit, shared account limit applies
  const m = getUser(ctx, 'a1x_matti');
  assert.equal(m.userLimit, undefined);
  assert.equal(m.accountLimit, '500');
});

void test('getUser throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getUser(ctx, 'ghost'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: ghost');
      return true;
    },
  );
  assert.throws(
    () => getUser(ctx, 'Liisa'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      return true;
    },
  );
});

void test('getProfile returns the install fields', () => {
  const { ctx } = fixtureCtx();
  const d = getProfile(ctx, 'liisa', 'kids');
  assert.deepEqual(d, {
    account: 'a1x',
    dlPath: 'p-bbbbbbbbbbbbbbbb',
    dohUrl: 'https://bbbbbbbbbbbbbbbb.example.com/dns-query',
    domain: 'example.com',
    dotName: 'bbbbbbbbbbbbbbbb.example.com',
    profile: 'kids',
    user: 'a1x_liisa',
  });
});

void test('getProfile throws typed errors', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getProfile(ctx, 'liisa', 'nope'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'profile not found: a1x_liisa/nope');
      return true;
    },
  );
  assert.throws(
    () => getProfile(ctx, 'Liisa', 'p'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'invalid name: Liisa');
      return true;
    },
  );
  // an unknown user is 'profile not found', like the bash row grep
  assert.throws(
    () => getProfile(ctx, 'ghost', 'p'),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'profile not found: ghost/p');
      return true;
    },
  );
});

void test('getProfile reads DOMAIN from config.env', () => {
  // no config.env → empty domain, the rest still resolves
  const { ctx } = makeCtx({});
  seedStore(ctx); // the profile row lives in the store since b3-1
  const d = getProfile(ctx, 'liisa', 'kids');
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
    storeProfiles(ctx).map((p) => `${p.user}/${p.profile}`),
    [
      'a1x_liisa/default',
      'a1x_liisa/kids',
      'a1x_matti/default',
      'b2y_anna/default',
    ],
  );
  assert.deepEqual(
    storeProfiles(ctx, 'a1x_liisa').map((p) => p.profile),
    ['default', 'kids'],
  );
  // seq order, not id order: b2y seeds before a1x here
  const { ctx: ctx2 } = makeCtx({});
  seedStore(
    ctx2,
    fixtureRows({
      profiles: [profRow('b2y_anna', 'b2y'), profRow('a1x_liisa', 'a1x')],
    }),
  );
  assert.deepEqual(
    storeProfiles(ctx2).map((p) => p.user),
    ['b2y_anna', 'a1x_liisa'],
  );
  // a missing store degrades to an empty set
  const { ctx: ctx3 } = makeCtx({});
  assert.deepEqual(storeProfiles(ctx3), []);
  assert.deepEqual(storeProfiles(ctx3, 'a1x_liisa'), []);
});

void test('storeProfileRow returns the row or null', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(storeProfileRow(ctx, 'a1x_liisa', 'kids'), {
    acct: 'a1x',
    dl: 'p-bbbbbbbbbbbbbbbb',
    profile: 'kids',
    sni: 'bbbbbbbbbbbbbbbb.example.com',
    statsOff: false,
    threatlogOff: false,
    user: 'a1x_liisa',
  });
  assert.equal(storeProfileRow(ctx, 'a1x_liisa', 'nope'), null);
  assert.equal(storeProfileRow(ctx, 'ghost', 'default'), null);
  const { ctx: ctx2 } = makeCtx({});
  assert.equal(storeProfileRow(ctx2, 'a1x_liisa', 'kids'), null);
});

void test("storeAccountUsers lists an account's users sorted", () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(storeAccountUsers(ctx, 'a1x'), ['a1x_liisa', 'a1x_matti']);
  assert.deepEqual(storeAccountUsers(ctx, 'b2y'), ['b2y_anna']);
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

void test('profilePairsOf/storeProfilePairs drop empty fields', () => {
  // the old userProfilePairs/luaFields greps needed [^"]+ — a row with
  // user="" or profile="" produced no pair; the store rows themselves still list
  const { ctx } = makeCtx({});
  seedStore(
    ctx,
    fixtureRows({
      profiles: [
        { ...profRow('a1x_liisa', 'a1x'), profile: 'default' },
        { ...profRow('a1x_liisa', 'a1x'), profile: 'kids' },
        { ...profRow('a1x_liisa', 'a1x'), profile: '' },
        { ...profRow('', 'b2y'), profile: 'default' },
      ],
    }),
  );
  const want: [string, string][] = [
    ['a1x_liisa', 'default'],
    ['a1x_liisa', 'kids'],
  ];
  assert.deepEqual(profilePairsOf(storeProfiles(ctx)), want);
  assert.deepEqual(storeProfilePairs(ctx), want);
  assert.equal(storeProfiles(ctx).length, 4);
});

void test('requireStoreUser resolves, rejects and reports missing', () => {
  const { ctx } = fixtureCtx();
  assert.equal(requireStoreUser(ctx, 'a1x_liisa'), 'a1x_liisa');
  assert.equal(requireStoreUser(ctx, 'liisa'), 'a1x_liisa');
  assert.throws(
    () => requireStoreUser(ctx, 'Liisa'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'invalid name: Liisa');
      return true;
    },
  );
  assert.throws(
    () => requireStoreUser(ctx, 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: ghost');
      return true;
    },
  );
  // ambiguity resolves against the users table like resolveUser did
  const { ctx: ctx2 } = makeCtx({});
  seedStore(
    ctx2,
    fixtureRows({
      profiles: [profRow('a1x_sam', 'a1x'), profRow('b2y_sam', 'b2y')],
    }),
  );
  assert.throws(
    () => requireStoreUser(ctx2, 'sam'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(
        err.message,
        'Several users named sam: a1x_sam b2y_sam. Use the full id.',
      );
      return true;
    },
  );
  // a missing store reads as no users — resolve passes the name through,
  // then the existence check reports not-found like the empty file did
  const { ctx: ctx3 } = makeCtx({});
  assert.throws(
    () => requireStoreUser(ctx3, 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: ghost');
      return true;
    },
  );
});
