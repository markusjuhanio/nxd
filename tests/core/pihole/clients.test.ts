// Data tests for core/pihole/clients.ts — syncClients' typed contract:
// the synced rows back, per-row hooks, NxdError('failed') when rows
// fail (hidden error #7), ExecError on a failed reload. Command-level
// stdout/exit coverage lives in tests/commands/users/.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { syncClients } from '../../../core/pihole/clients.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { bin, fixtureCtx, piFake, syncRunner } from '../../helpers.ts';

void test('syncClients recreates rows per user', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = syncRunner();
  ctx.runner = runner;
  const { calls: piCalls, fetchFn } = piFake();
  ctx.piFetch = fetchFn;
  const errors: string[] = [];
  const named: string[] = [];
  const synced = await syncClients(ctx, {
    onError: (m) => {
      errors.push(m);
    },
    onNamed: (c) => {
      named.push(`${c.user}/${c.profile}`);
    },
  });
  assert.deepEqual(errors, []);
  const names = [
    'a1x_liisa/default',
    'a1x_liisa/kids',
    'a1x_matti/default',
    'b2y_anna/default',
  ];
  assert.deepEqual(named, names);
  assert.deepEqual(
    synced.map((c) => `${c.user}/${c.profile}`),
    names,
  );
  assert.deepEqual(
    synced.map((c) => c.ip),
    ['10.200.1.1', '10.200.1.2', '10.200.2.1', '10.201.1.1'],
  );
  // POST /clients bodies: comment = user/profile, group resolved per ip
  const posts = piCalls.filter(
    (c) => c.url.endsWith('/clients') && c.init?.method === 'POST',
  );
  assert.equal(posts.length, 4);
  const bodies = posts.map(
    (c) =>
      JSON.parse(c.init?.body ?? '') as {
        comment: string;
        groups: number[];
      },
  );
  assert.deepEqual(
    bodies.map((b) => b.comment),
    names,
  );
  // kids ip keeps its filter group (id 7), the rest get Default (id 5)
  assert.deepEqual(
    bodies.map((b) => b.groups),
    [[5], [7], [5], [5]],
  );
  // own_link_profile ran for every row (changes() queries after each)
  assert.ok(calls.length > 0);
  // one login + one logout for the whole run
  const auths = piCalls.filter((c) => c.url.endsWith('/auth'));
  assert.equal(auths.length, 2);
  assert.equal(auths[0]?.init?.method, 'POST');
  assert.equal(auths[1]?.init?.method, 'DELETE');
});

void test('syncClients row failures → failed throw after the reload', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = syncRunner();
  ctx.runner = runner;
  // POST /clients 500 → every addClient fails; own_link_profile still
  // runs; the reload still runs; then 'failed' throws with the count
  const { fetchFn } = piFake({ postStatus: 500 });
  ctx.piFetch = fetchFn;
  const errors: string[] = [];
  const named: string[] = [];
  await assert.rejects(
    syncClients(ctx, {
      onError: (m) => {
        errors.push(m);
      },
      onNamed: (c) => {
        named.push(c.ip);
      },
    }),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'failed');
      assert.equal(err.message, '4 of 4 clients failed');
      return true;
    },
  );
  assert.deepEqual(named, []);
  assert.deepEqual(errors, Array(4).fill('Pi-hole API error (HTTP 500)'));
  // the reload still ran before the throw
  assert.ok(
    calls.some(
      (c) => c.argv[0] === bin.pihole && c.argv.includes('reloadlists'),
    ),
  );
});

void test('syncClients reload failure → ExecError keeps the child code', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner({ reloadCode: 3 });
  ctx.runner = runner;
  ctx.piFetch = piFake().fetchFn;
  await assert.rejects(syncClients(ctx), (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.equal(err.code, 3);
    return true;
  });
});
