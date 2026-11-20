// Tests for commands/users/allow-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/allow-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import {
  bin,
  errText,
  fixtureCtx,
  inText,
  makeIo,
  makeRunner,
  outText,
  ownWriter,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;
const USAGE =
  'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>\n';

void test('allow-domain profile level', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner, txns } = ownWriter();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'allowed: example.com for a1x_liisa/default\n');
  assert.equal(errText(err), '');
  // one count query + one stdin transaction + one reloadlists
  const piholCalls = calls.filter((c) => c.argv[0] === PIHOL);
  assert.equal(piholCalls.length, 2);
  const txn = txns[0] ?? '';
  assert.ok(
    txn.includes(
      "VALUES ('p_a1x_liisa_default', 1, 'own domains: a1x_liisa/default')",
    ),
  );
  assert.ok(txn.includes("SELECT 0, 'example.com', 1, 'own'"));
  assert.ok(txn.includes("c.ip IN ('10.200.1.1')"));
  assert.ok(
    calls.some(
      (c) => c.argv[0] === bin.pihole && c.argv.includes('reloadlists'),
    ),
  );
  // roadmap 2b A2 — the store mirror got the same rule
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/default',
    },
  ]);
});

void test('allow-domain user and account levels', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter();
  ctx.runner = runner;
  // user level: allow keeps only default/ads rows → kids ip excluded
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'all', 'example.com'], io),
    0,
  );
  assert.equal(
    outText(out),
    'allowed: example.com for a1x_liisa (default and ads profiles)\n',
  );
  assert.ok(txns[0]?.includes("'ua_a1x_liisa'"));
  assert.ok(txns[0]?.includes("c.ip IN ('10.200.1.1')"));
  // account level: aa_ group, default/ads rows of every account user
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'example.com'], io2), 0);
  assert.equal(
    outText(out2),
    'allowed: example.com for @a1x (default and ads profiles)\n',
  );
  assert.ok(txns[1]?.includes("'aa_a1x'"));
  assert.ok(txns[1]?.includes("c.ip IN ('10.200.1.1','10.200.2.1')"));
  // the store mirror carries one row per level
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'example.com',
      target: 'a1x',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'example.com',
      target: 'a1x_liisa',
    },
  ]);
});

void test('allow-domain kids/security confirm', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = ownWriter();
  ctx.runner = runner;
  // 'n' → cancelled, no pihole traffic at all
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true);
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'example.com'], io),
    1,
  );
  assert.equal(outText(out), 'cancelled\n');
  assert.ok(errText(err).includes('bypasses kids protection'));
  assert.equal(calls.length, 0);
  // 'y' → proceeds
  const { io: io2, out: out2 } = makeIo();
  io2.in = inText('y\n', true);
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'example.com'], io2),
    0,
  );
  assert.equal(outText(out2), 'allowed: example.com for a1x_liisa/kids\n');
  // IFS trim: '  yes  ' still matches ^[yY]([eE][sS])?$
  const { io: io3 } = makeIo();
  io3.in = inText('  yes  \n');
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'example.com'], io3),
    0,
  );
  // EOF → silent exit 1 like the bash read failure under set -e
  const { err: err4, io: io4, out: out4 } = makeIo();
  io4.in = inText('');
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'example.com'], io4),
    1,
  );
  assert.equal(outText(out4), '');
  assert.equal(errText(err4), '');
});

void test('allow-domain errors and rule limit', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = ownWriter({ count: '200\n' });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    1,
  );
  assert.equal(
    errText(err),
    'rule limit reached (200) for a1x_liisa/default\n',
  );
  // usage / resolution errors
  const { runner: r2 } = ownWriter();
  ctx.runner = r2;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i2), 1);
  assert.equal(errText(e2), USAGE);
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], i3), 1);
  assert.equal(errText(e3), USAGE);
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', 'default', 'x.com'], i4), 1);
  assert.equal(errText(e4), 'user not found: ghost\n');
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(errText(e5), 'unknown account: ghost\n');
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'bad_domain!'], i6),
    1,
  );
  assert.equal(errText(e6), 'invalid domain: bad_domain!\n');
  // own_db failure → set -e exit with the child's code
  const { runner: r3 } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r3;
  const { io: i7 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], i7),
    1,
  );
  // reloadlists failure → its exit code survives
  const { ctx: ctx2 } = fixtureCtx();
  const { runner: r4 } = ownWriter({ reloadCode: 3 });
  ctx2.runner = r4;
  const { io: i8 } = makeIo();
  assert.equal(
    await runMain(main, ctx2, ['liisa', 'default', 'example.com'], i8),
    3,
  );
});
