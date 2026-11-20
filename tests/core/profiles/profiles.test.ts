// Tests for core/profiles/profiles.ts — getProfile returns data and
// throws typed errors; output text is pinned by
// tests/commands/users/show-profile.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getProfile } from '../../../core/profiles/profiles.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import {
  bin,
  FIXTURE,
  fixtureCtx,
  makeCtx,
  makeRunner,
  piholeHandler,
  seedStore,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('getProfile returns the install fields', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.2': 'Kids,Samsung' } }),
  });
  ctx.runner = runner;
  const d = await getProfile(ctx, 'liisa', 'kids');
  assert.deepEqual(d, {
    account: 'a1x',
    dlPath: 'd2',
    dohPath: '/p2',
    domain: 'example.com',
    dotName: 's2.example.com',
    ecs: '10.200.1.2/32',
    group: 'Kids,Samsung',
    profile: 'kids',
    user: 'a1x_liisa',
  });
});

void test('getProfile throws typed errors', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({});
  ctx.runner = runner;
  await assert.rejects(getProfile(ctx, 'liisa', 'nope'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    assert.equal(err.message, 'profile not found: a1x_liisa/nope');
    return true;
  });
  await assert.rejects(getProfile(ctx, 'Liisa', 'p'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'invalid');
    assert.equal(err.message, 'invalid name: Liisa');
    return true;
  });
  // an unknown user is 'profile not found', like the bash row grep
  await assert.rejects(getProfile(ctx, 'ghost', 'p'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    assert.equal(err.message, 'profile not found: ghost/p');
    return true;
  });
});

void test('getProfile propagates a db failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [PIHOL]: () => ({ code: 3 }) });
  ctx.runner = runner;
  // strict clientGroups: a failing pihole-FTL is an ExecError, not 'Default'
  await assert.rejects(getProfile(ctx, 'liisa', 'kids'), ExecError);
});

void test('getProfile reads DOMAIN from config.env', async () => {
  // no config.env → empty domain, the rest still resolves
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // the profile row lives in the store since b3-1
  const { runner } = makeRunner({ [PIHOL]: () => ({ stdout: '' }) });
  ctx.runner = runner;
  const d = await getProfile(ctx, 'liisa', 'kids');
  assert.equal(d.domain, '');
  assert.equal(d.group, 'Default'); // '' from the db maps to Default
});
