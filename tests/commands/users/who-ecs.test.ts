// Tests for commands/users/who-ecs.ts — exact stdout/stderr/exit code via
// runMain. The text checks moved unchanged from the deleted
// tests/core/users/who-ecs.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/who-ecs.ts';
import { runMain } from '../../../core/runtime/cli.ts';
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
  assert.equal(await runMain(main, ctx, ['10.200.1.1/32'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'a1x a1x_liisa default Kids\n');
  assert.equal(calls.length, 1); // one address → one group query
});

void test('who-ecs multi-row and errors', async () => {
  const usersLua = `return {
  { user="a1x_liisa", profile="default", dl="d1", path="/p1", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="alt", dl="d2", path="/p2", sni="s", ecs="10.200.1.1/32", acct="a1x" },
}
`;
  const { ctx } = fixtureCtx({ usersLua });
  const { calls, runner } = makeRunner({ [PIHOL]: () => ({ stdout: '' }) });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['10.200.1.1'], io), 0);
  // file order preserved, empty group → Default
  assert.equal(
    outText(out),
    'a1x a1x_liisa default Default\na1x a1x_liisa alt Default\n',
  );
  assert.equal(calls.length, 1); // queried once, not per row
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io2), 1);
  assert.equal(errText(err2), 'usage: who-ecs <ip>[/32]\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['10.300.1.1'], io3), 1);
  assert.equal(errText(err3), 'not an ECS address: 10.300.1.1\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['10.200.9.9'], io4), 1);
  assert.equal(errText(err4), 'no profile owns 10.200.9.9\n');
});

void test('who-ecs db failure exits the child code, no partial rows', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [PIHOL]: () => ({ code: 3 }) });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['10.200.1.1'], io), 3);
  assert.equal(outText(out), '');
  assert.match(errText(err), /exited with code 3\n$/);
});
