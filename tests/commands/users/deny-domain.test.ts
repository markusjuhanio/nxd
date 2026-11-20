// Tests for commands/users/deny-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/deny-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import {
  errText,
  fixtureCtx,
  inText,
  makeIo,
  outText,
  ownWriter,
} from '../../helpers.ts';

void test('deny-domain all levels, no confirm', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter();
  ctx.runner = runner;
  // profile level — kids included, NO prompt for deny
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true); // even a 'n' is never read
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'blocked.example'], io),
    0,
  );
  assert.equal(outText(out), 'denied: blocked.example for a1x_liisa/kids\n');
  assert.equal(errText(err), '');
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes("SELECT 1, 'blocked.example', 1, 'own'"));
  assert.ok(txns[0]?.includes("c.ip IN ('10.200.1.2')"));
  // user level wildcard → regex type 3, ud_ group, all user ips
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'all', '*.bad.com'], io2), 0);
  assert.equal(
    outText(out2),
    'denied: *.bad.com for a1x_liisa (all profiles)\n',
  );
  assert.ok(txns[1]?.includes("'ud_a1x_liisa'"));
  assert.ok(txns[1]?.includes("SELECT 3, '(\\.|^)bad\\.com$', 1, 'own'"));
  assert.ok(txns[1]?.includes("c.ip IN ('10.200.1.1','10.200.1.2')"));
  // account level → ad_ group, all account ips
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'acct.example'], io3), 0);
  assert.equal(outText(out3), 'denied: acct.example for @a1x\n');
  assert.ok(txns[2]?.includes("'ad_a1x'"));
  assert.ok(
    txns[2]?.includes("c.ip IN ('10.200.1.1','10.200.1.2','10.200.2.1')"),
  );
  // roadmap 2b A2 — the store mirror carries one row per level; the
  // wildcard stored kind 'regex' with the bare name
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'acct.example',
      target: 'a1x',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'blocked.example',
      target: 'a1x_liisa/kids',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'regex',
      level: 'user',
      name: 'bad.com',
      target: 'a1x_liisa',
    },
  ]);
});

void test('deny-domain usage and resolution errors', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = ownWriter();
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], i2), 1);
  assert.equal(
    errText(e2),
    'usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', 'default', 'x.com'], i3), 1);
  assert.equal(errText(e3), 'user not found: ghost\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'bad_domain!'], i4),
    1,
  );
  assert.equal(errText(e4), 'invalid domain: bad_domain!\n');
});
