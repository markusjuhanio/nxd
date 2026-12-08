// Tests for commands/users/deny-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1 — a row in own_domains IS the rule).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/deny-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import {
  fixtureCtx,
  inText,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const USAGE =
  'usage: deny-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>\n';

void test('deny-domain all levels, no confirm', async () => {
  const { ctx } = fixtureCtx();
  // profile level — kids included, NO prompt for deny
  const { err, io, out } = makeIo();
  io.stdin = inText('n\n', true); // even a 'n' is never read
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'blocked.example'], io),
    0,
  );
  assert.equal(stdoutText(out), 'denied: blocked.example for a1x/liisa/kids\n');
  assert.equal(stderrText(err), '');
  // user level wildcard → stored kind 'regex' with the bare name
  const { io: io2, out: out2 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'all', '*.bad.com'], io2),
    0,
  );
  assert.equal(
    stdoutText(out2),
    'denied: *.bad.com for a1x/liisa (all profiles)\n',
  );
  // account level
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'acct.example'], io3), 0);
  assert.equal(stdoutText(out3), 'denied: acct.example for @a1x\n');
  // the store carries one row per level
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'acct.example',
      profile: '',
      user: '',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'blocked.example',
      profile: 'kids',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'regex',
      level: 'user',
      name: 'bad.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  // a duplicate insert reports 'already present', not 'denied'
  const { io: io4, out: out4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'blocked.example'], io4),
    0,
  );
  assert.equal(
    stdoutText(out4),
    'already present: blocked.example for a1x/liisa/kids\n',
  );
});

void test('deny-domain usage and resolution errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), USAGE);
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], i2), 1);
  assert.equal(stderrText(e2), USAGE);
  const { err: e3, io: i3 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'ghost', 'default', 'x.com'], i3),
    1,
  );
  assert.equal(stderrText(e3), 'user not found: a1x/ghost\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'bad_domain!'], i4),
    1,
  );
  assert.equal(stderrText(e4), 'invalid domain: bad_domain!\n');
});
