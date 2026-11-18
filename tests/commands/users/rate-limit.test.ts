// Tests for commands/users/rate-limit.ts — exact stdout/stderr/exit code
// via runMain. applyLimit throws now: the write-mode failures exit
// non-zero with the message on stderr.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { main } from '../../../commands/users/rate-limit.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

// rate-limit.sh:19-21,26,28 — read mode: sorted keys, _ip displayed as ip.
void test('rate-limit read modes', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    outText(out),
    '@a1x 500 qps\nip 50 qps\na1x_liisa 100 qps\nb2y_anna 0 qps\n',
  );
  assert.equal(errText(err), '');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], io2), 0);
  // rate-limit.sh:28 — single-target read has NO ' qps' suffix
  assert.equal(outText(out2), 'a1x_liisa 100\n');
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ip'], io3), 0);
  assert.equal(outText(out3), 'ip 50\n');
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x'], io4), 0);
  assert.equal(outText(out4), '@a1x 500\n');
  // unknown names read as 'no limit' (read mode never checks existence)
  const { io: io5, out: out5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], io5), 0);
  assert.equal(outText(out5), 'ghost no limit\n');
  // empty limits.lua → 'no limits set'
  const { ctx: ctx2 } = makeCtx({ usersLua: FIXTURE.usersLua }, NOW);
  const { io: io6, out: out6 } = makeIo();
  assert.equal(await runMain(main, ctx2, [], io6), 0);
  assert.equal(outText(out6), 'no limits set\n');
});

// rate-limit.sh:12-16,32-61 — write mode through applyLimit.
void test('rate-limit write modes', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '75'], io), 0);
  assert.equal(outText(out), 'limit for a1x_liisa: 75 qps per profile\n');
  assert.equal(errText(err), '');
  // limits.lua exists → atomicRewrite (no install spawn — that's the
  // create case only)
  assert.equal(calls.filter((c) => c.argv[0] === bin.install).length, 0);
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa = 75,'));
  // _ip writes 'per-IP limit' and restarts dnsdist
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ip', '25'], io2), 0);
  assert.equal(outText(out2), 'per-IP limit: 25 qps (0 = off)\n');
  assert.ok(calls.some((c) => c.argv[0] === bin.systemctl));
  // account limit
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', '200'], io3), 0);
  assert.equal(
    outText(out3),
    'limit for account a1x: 200 qps shared by all its profiles\n',
  );
  // qps '0' removes a user key
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '0'], io4), 0);
  assert.equal(outText(out4), 'limit removed from a1x_liisa\n');
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa ='));
});

void test('rate-limit bashTestInt decimal semantics', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // '08'/'010' are DECIMAL in [ ] compares: 8 and 10, stored verbatim
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '08'], io), 0);
  assert.equal(outText(out), 'limit for a1x_liisa: 08 qps per profile\n');
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa = 08,'));
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '010'], io2), 0);
  assert.equal(outText(out2), 'limit for a1x_liisa: 010 qps per profile\n');
});

void test('rate-limit errors and check-config restore', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'abc'], io), 1);
  assert.equal(errText(err), 'limit must be a number\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', '5'], io2), 1);
  assert.equal(errText(err2), 'no such account: ghost\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', '5'], io3), 1);
  assert.equal(errText(err3), 'no such user: ghost\n');
  // dnsdist --check-config failure → .bak restored, old limits kept
  const before = readFileSync(ctx.limitsLua, 'utf8');
  const { runner: runner2 } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 1 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner2;
  const { err: err4, io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '9'], io4), 1);
  assert.equal(outText(out4), '');
  assert.equal(errText(err4), 'config check failed, old limits restored\n');
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before);
});
