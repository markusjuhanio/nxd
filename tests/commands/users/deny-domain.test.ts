// Tests for commands/users/deny-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1 — a row in own_domains IS the rule).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/deny-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import { errText, fixtureCtx, inText, makeIo, outText } from '../../helpers.ts';

const USAGE =
  'usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>  or  service <domain>\n';

void test('deny-domain all levels, no confirm', async () => {
  const { ctx } = fixtureCtx();
  // profile level — kids included, NO prompt for deny
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true); // even a 'n' is never read
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'blocked.example'], io),
    0,
  );
  assert.equal(outText(out), 'denied: blocked.example for a1x_liisa/kids\n');
  assert.equal(errText(err), '');
  // user level wildcard → stored kind 'regex' with the bare name
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'all', '*.bad.com'], io2), 0);
  assert.equal(
    outText(out2),
    'denied: *.bad.com for a1x_liisa (all profiles)\n',
  );
  // account level
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'acct.example'], io3), 0);
  assert.equal(outText(out3), 'denied: acct.example for @a1x\n');
  // service level — the global deny (C2-1), target '' rows
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['service', 'svc.example'], io4), 0);
  assert.equal(outText(out4), 'denied: svc.example for service\n');
  // the store carries one row per level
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
      kind: 'exact',
      level: 'service',
      name: 'svc.example',
      target: '',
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
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), USAGE);
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], i2), 1);
  assert.equal(errText(e2), USAGE);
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
