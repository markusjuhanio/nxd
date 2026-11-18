// Tests for commands/users/show-user.ts — exact stdout/stderr/exit code
// via runMain. The text checks moved unchanged from the deleted
// tests/core/users/show-user.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-user.ts';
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

void test('show-user', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'account: a1x (shared limit: 500 qps)',
      'user limit (per profile): 100 qps',
      '',
      'PROFILE      ECS              PIHOLE-GROUP',
      'default      10.200.1.1/32    Kids',
      'kids         10.200.1.2/32    Default',
    ].join('\n') + '\n',
  );
  // one group query per profile row, ip = ecs minus /32
  assert.equal(calls.length, 2);
  assert.ok((calls[0]?.argv.at(-1) ?? '').includes("c.ip='10.200.1.1'"));
  assert.ok((calls[1]?.argv.at(-1) ?? '').includes("c.ip='10.200.1.2'"));
});

void test('show-user errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-user <user>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], io2), 1);
  assert.equal(errText(err2), 'user not found: ghost\n');
});

void test('show-user db failure exits the child code', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [PIHOL]: () => ({ code: 3 }) });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // strict group queries: a failed pihole-FTL is a real error now
  // (was 'Default' before the core/commands split)
  assert.equal(await runMain(main, ctx, ['liisa'], io), 3);
  assert.equal(outText(out), '');
  assert.match(errText(err), /exited with code 3\n$/);
});
