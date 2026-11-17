// Tests for core/users/ecs.ts — findEcsOwners returns data and throws
// typed errors; output text is pinned by tests/commands/users/who-ecs.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { findEcsOwners } from '../../../core/users/ecs.ts';
import { bin, fixtureCtx, makeRunner, piholeHandler } from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('findEcsOwners returns the owner rows', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const owners = await findEcsOwners(ctx, '10.200.1.1/32');
  assert.deepEqual(owners, [
    { account: 'a1x', group: 'Kids', profile: 'default', user: 'a1x_liisa' },
  ]);
  assert.equal(calls.length, 1);
});

void test('findEcsOwners queries the group once for many rows', async () => {
  const usersLua = `return {
  { user="a1x_liisa", profile="default", dl="d1", path="/p1", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="alt", dl="d2", path="/p2", sni="s", ecs="10.200.1.1/32", acct="a1x" },
}
`;
  const { ctx } = fixtureCtx({ usersLua });
  const { calls, runner } = makeRunner({ [PIHOL]: () => ({ stdout: '' }) });
  ctx.runner = runner;
  const owners = await findEcsOwners(ctx, '10.200.1.1');
  // file order kept, '' group → 'Default', one db query total
  assert.deepEqual(owners, [
    {
      account: 'a1x',
      group: 'Default',
      profile: 'default',
      user: 'a1x_liisa',
    },
    { account: 'a1x', group: 'Default', profile: 'alt', user: 'a1x_liisa' },
  ]);
  assert.equal(calls.length, 1);
});

void test('findEcsOwners rejects bad input and misses', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({});
  ctx.runner = runner;
  await assert.rejects(findEcsOwners(ctx, '10.300.1.1'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'invalid');
    assert.equal(err.message, 'not an ECS address: 10.300.1.1');
    return true;
  });
  await assert.rejects(findEcsOwners(ctx, '10.200.9.9'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    assert.equal(err.message, 'no profile owns 10.200.9.9');
    return true;
  });
});

void test('findEcsOwners propagates a db failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [PIHOL]: () => ({ code: 3 }) });
  ctx.runner = runner;
  await assert.rejects(findEcsOwners(ctx, '10.200.1.1'), ExecError);
});
