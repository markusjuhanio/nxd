// Tests for commands/users/sync-pihole-clients.ts — exact
// stdout/stderr/exit code via runMain (ported from the deleted core
// command test, S13a; the row-failure delta is the approved hidden
// error #7: per-row stderr lines + 'N of M clients failed' + exit 1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/sync-pihole-clients.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  errText,
  fixtureCtx,
  makeIo,
  outText,
  piFake,
  syncRunner,
} from '../../helpers.ts';

void test('sync-pihole-clients recreates rows per user', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner();
  ctx.runner = runner;
  const { calls: piCalls, fetchFn } = piFake();
  ctx.piFetch = fetchFn;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'named a1x_liisa/default (10.200.1.1)',
      'named a1x_liisa/kids (10.200.1.2)',
      'named a1x_matti/default (10.200.2.1)',
      'named b2y_anna/default (10.201.1.1)',
    ].join('\n') + '\n',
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
    [
      'a1x_liisa/default',
      'a1x_liisa/kids',
      'a1x_matti/default',
      'b2y_anna/default',
    ],
  );
  // kids ip keeps its filter group (id 7), the rest get Default (id 5)
  assert.deepEqual(
    bodies.map((b) => b.groups),
    [[5], [7], [5], [5]],
  );
  // one login + one logout for the whole run
  const auths = piCalls.filter((c) => c.url.endsWith('/auth'));
  assert.equal(auths.length, 2);
  assert.equal(auths[0]?.init?.method, 'POST');
  assert.equal(auths[1]?.init?.method, 'DELETE');
});

void test('sync-pihole-clients row failures → summary + exit 1', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner();
  ctx.runner = runner;
  // POST /clients 500 → 'Pi-hole API error (HTTP 500)' on stderr per row,
  // the 'named' line skipped, the loop continues (no set -e) — then the
  // failed summary and exit 1 (was silently 0 before step 3)
  const { fetchFn } = piFake({ postStatus: 500 });
  ctx.piFetch = fetchFn;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(outText(out), '');
  assert.equal(
    errText(err),
    'Pi-hole API error (HTTP 500)\n'.repeat(4) + '4 of 4 clients failed\n',
  );
});

void test('sync-pihole-clients reload failure → its exit code', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner({ reloadCode: 3 });
  ctx.runner = runner;
  ctx.piFetch = piFake().fetchFn;
  const { io } = makeIo();
  // reloadlists failure → its exit code is the script's status
  assert.equal(await runMain(main, ctx, [], io), 3);
});
