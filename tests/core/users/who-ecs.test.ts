// Tests for core/users/who-ecs.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { whoEcs } from '../../../core/users/who-ecs.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  piholeHandler,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('who-ecs', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await whoEcs(ctx, ['10.200.1.1/32'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'a1x a1x_liisa default Kids\n');
  assert.equal(calls.length, 1); // one row → one query (strict, set -e)
});

void test('who-ecs multi-row and errors', async () => {
  const usersLua = `return {
  { user="a1x_liisa", profile="default", dl="d1", path="/p1", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="alt", dl="d2", path="/p2", sni="s", ecs="10.200.1.1/32", acct="a1x" },
}
`;
  const { ctx } = fixtureCtx({ usersLua });
  const { runner } = makeRunner({ [PIHOL]: () => ({ stdout: '' }) });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await whoEcs(ctx, ['10.200.1.1'], io), 0);
  // file order preserved, empty group → Default
  assert.equal(
    outText(out),
    'a1x a1x_liisa default Default\na1x a1x_liisa alt Default\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await whoEcs(ctx, [], io2), 1);
  assert.equal(errText(err2), 'usage: who-ecs <ip>[/32]\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await whoEcs(ctx, ['10.300.1.1'], io3), 1);
  assert.equal(errText(err3), 'not an ECS address: 10.300.1.1\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await whoEcs(ctx, ['10.200.9.9'], io4), 1);
  assert.equal(errText(err4), 'no profile owns 10.200.9.9\n');
});
