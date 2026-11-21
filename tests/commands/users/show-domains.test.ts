// Tests for commands/users/show-domains.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// reads the store since C2-1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-domains.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  errText,
  FIXTURE,
  fixtureCtx,
  makeCtx,
  makeIo,
  outText,
  ownRows,
} from '../../helpers.ts';

const USAGE =
  'usage: show-domains <user> [profile|all]  or  @<account>  or  service\n';

const seeded = () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      action: 'deny',
      comment: 'own',
      kind: 'regex',
      level: 'profile',
      name: 'bad.com',
      target: 'a1x_liisa/kids',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'acct.example.com',
      target: 'a1x',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'blocked.example.com',
      target: 'a1x',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'user.example.com',
      target: 'a1x_liisa',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'svc.example',
      target: '',
    },
  ]);
  return ctx;
};

void test('show-domains all levels', async () => {
  const ctx = seeded();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'own domains · a1x_liisa',
      'user (all profiles) · 1',
      '  allow user.example.com',
      'profile default · 0',
      '  none',
      'profile kids · 1',
      '  deny *.bad.com',
      'account @a1x · 2',
      '  allow acct.example.com',
      '  deny blocked.example.com',
    ].join('\n') + '\n',
  );
});

void test('show-domains single level and errors', async () => {
  const ctx = seeded();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  // single-level form titles "own domains · <label>" (show-domains.sh:34)
  assert.equal(
    outText(out),
    'own domains · a1x_liisa/kids · 1\n  deny *.bad.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x'], io2), 0);
  assert.equal(
    outText(out2),
    'own domains · @a1x · 2\n  allow acct.example.com\n  deny blocked.example.com\n',
  );
  // the service level (C2-1)
  const { io: io2b, out: out2b } = makeIo();
  assert.equal(await runMain(main, ctx, ['service'], io2b), 0);
  assert.equal(
    outText(out2b),
    'own domains · service · 1\n  deny svc.example\n',
  );
  // a domain argument is refused with the usage line (show-domains.sh:34)
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids', 'a.com'], io3), 1);
  assert.equal(errText(err3), USAGE);
  // an INVALID domain reports its parse error first (own_args order)
  const { err: err4, io: io4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'bad_domain!'], io4),
    1,
  );
  assert.equal(errText(err4), 'invalid domain: bad_domain!\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io5), 1);
  assert.equal(errText(err5), USAGE);
});

void test('show-domains missing store → degraded sections', async () => {
  // a missing store reads as "· 0" / "  none" like the failed gravity
  // read did (listOwnDomains' null count → empty list)
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['service'], io), 0);
  assert.equal(outText(out), 'own domains · service · 0\n  none\n');
});
