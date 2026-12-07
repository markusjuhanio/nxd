// Tests for core/checks/profile.ts — getInspect's typed per-profile
// users.cdb records (output rows live in
// tests/commands/checks/inspect.test.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decodeCategoryMask } from '../../../core/cdb/records.ts';
import { getInspect } from '../../../core/checks/profile.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, ownRows, seedBundle } from '../../helpers.ts';

void test('getInspect — every profile of a user, store order', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const d = getInspect(ctx, { account: 'a1x', user: 'liisa' });
  assert.equal(d.user, 'a1x/liisa');
  assert.deepEqual(
    d.profiles.map((p) => p.profile),
    ['default', 'kids'],
  );
  const rec = d.profiles[0].record;
  assert.ok(rec);
  assert.equal(rec.user, 'liisa');
  assert.equal(rec.profile, 'default');
  assert.equal(rec.acct, 'a1x');
  assert.deepEqual(decodeCategoryMask(rec.categories).sort(), [
    'ads',
    'threat',
  ]);
  assert.equal(rec.userLimit, 100);
  assert.equal(rec.accountLimit, 500); // @a1x
  assert.equal(rec.debugUntil, 1893456000); // the debug_expiries row
  assert.equal(rec.statsOff, false);
  assert.deepEqual(rec.ownRules, []);
  const kids = d.profiles[1].record;
  assert.ok(kids);
  assert.equal(kids.categories, 0xff); // kids blocks all categories
});

void test('getInspect — profile filter', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const d = getInspect(ctx, { account: 'a1x', profile: 'kids', user: 'liisa' });
  assert.equal(d.profiles.length, 1);
  assert.equal(d.profiles[0].profile, 'kids');
  assert.ok(d.profiles[0].record);
});

void test('getInspect — missing record is data, not an error', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { users: [] });
  const d = getInspect(ctx, { account: 'a1x', user: 'liisa' });
  assert.equal(d.profiles.length, 2);
  for (const p of d.profiles) {
    assert.equal(p.record, null);
  }
});

void test('getInspect — own rules come through the record', () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: '',
      kind: 'regex',
      level: 'profile',
      name: 'bad.example.com',
      profile: 'default',
      user: 'liisa',
    },
  ]);
  seedBundle(ctx);
  const d = getInspect(ctx, {
    account: 'a1x',
    profile: 'default',
    user: 'liisa',
  });
  assert.deepEqual(d.profiles[0].record?.ownRules, [
    { action: 'deny', below: true, name: 'bad.example.com' },
  ]);
});

void test('getInspect error kinds', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  assert.throws(
    () => getInspect(ctx, { account: 'a1x', user: 'ghost' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'user not found: a1x/ghost');
      return true;
    },
  );
  assert.throws(
    () => getInspect(ctx, { account: 'a1x', profile: 'nosuch', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: a1x/liisa/nosuch');
      return true;
    },
  );
  assert.throws(
    () => getInspect(ctx, { account: 'a1x', profile: 'BAD!', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'invalid');
      assert.equal(e.message, 'invalid name: BAD!');
      return true;
    },
  );
});

void test('getInspect — missing bundle file is loud', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => getInspect(ctx, { account: 'a1x', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.match(e.message, /bundle file missing: .*users\.cdb/);
      return true;
    },
  );
});
