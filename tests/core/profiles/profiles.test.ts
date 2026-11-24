// Tests for core/profiles/profiles.ts — getProfile returns data and
// throws typed errors; output text is pinned by
// tests/commands/users/show-profile.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getProfile } from '../../../core/profiles/profiles.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, makeCtx, seedStore } from '../../helpers.ts';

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
