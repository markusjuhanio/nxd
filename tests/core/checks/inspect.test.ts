// Tests for core/checks/inspect.ts — getInspect's typed per-profile
// users.cdb records (output rows live in
// tests/commands/checks/inspect.test.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { maskCategories } from '../../../core/cdb/records.ts';
import { getInspect } from '../../../core/checks/inspect.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, ownRows, seedBundle } from '../../helpers.ts';

void test('getInspect — every profile of a user, store order', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const d = getInspect(ctx, { user: 'liisa' });
  assert.equal(d.user, 'a1x_liisa'); // resolved from the short name
  assert.deepEqual(
    d.profiles.map((p) => p.profile),
    ['default', 'kids'],
  );
  const def = d.profiles[0];
  assert.equal(def.missing, false);
  const rec = def.record;
  assert.ok(rec);
  assert.equal(rec.user, 'a1x_liisa');
  assert.equal(rec.profile, 'default');
  assert.equal(rec.acct, 'a1x');
  assert.equal(rec.profileNo, 1); // ecs 10.200.1.1 → 4th octet
  assert.deepEqual(maskCategories(rec.categories).sort(), ['ads', 'threat']);
  assert.equal(rec.userLimit, 100);
  assert.equal(rec.accountLimit, 500); // @a1x
  assert.equal(rec.debugUntil, 1893456000); // debug.lua row
  assert.equal(rec.statsOff, false);
  assert.deepEqual(rec.ownRules, []);
  const kids = d.profiles[1].record;
  assert.ok(kids);
  assert.equal(kids.categories, 0xff); // kids blocks all categories
  assert.equal(kids.profileNo, 2);
});

void test('getInspect — profile filter', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const d = getInspect(ctx, { profile: 'kids', user: 'liisa' });
  assert.equal(d.profiles.length, 1);
  assert.equal(d.profiles[0].profile, 'kids');
  assert.equal(d.profiles[0].missing, false);
});

void test('getInspect — missing record is data, not an error', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { users: [] });
  const d = getInspect(ctx, { user: 'liisa' });
  assert.equal(d.profiles.length, 2);
  for (const p of d.profiles) {
    assert.equal(p.missing, true);
    assert.equal(p.record, null);
  }
});

void test('getInspect — own rules come through the record', () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      action: 'deny',
      comment: '',
      kind: 'regex',
      level: 'profile',
      name: 'bad.example.com',
      target: 'a1x_liisa/default',
    },
  ]);
  seedBundle(ctx);
  const d = getInspect(ctx, { profile: 'default', user: 'liisa' });
  assert.deepEqual(d.profiles[0].record?.ownRules, [
    { action: 'deny', below: true, name: 'bad.example.com' },
  ]);
});

void test('getInspect error kinds', () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  assert.throws(
    () => getInspect(ctx, { user: 'ghost' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'user not found: ghost');
      return true;
    },
  );
  assert.throws(
    () => getInspect(ctx, { profile: 'nosuch', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: a1x_liisa/nosuch');
      return true;
    },
  );
  assert.throws(
    () => getInspect(ctx, { profile: 'BAD!', user: 'liisa' }),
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
    () => getInspect(ctx, { user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.match(e.message, /bundle file missing: .*users\.cdb/);
      return true;
    },
  );
});
