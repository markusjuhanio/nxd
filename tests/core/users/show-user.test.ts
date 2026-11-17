// Tests for core/users/show-user.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { showUser } from '../../../core/users/show-user.ts';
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
  assert.equal(await showUser(ctx, ['liisa'], io), 0);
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
  assert.equal(await showUser(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-user <user>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await showUser(ctx, ['ghost'], io2), 1);
  assert.equal(errText(err2), 'user not found: ghost\n');
});
