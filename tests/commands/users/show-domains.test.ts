// Tests for commands/users/show-domains.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// reads the store since C2-1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-domains.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  ownRows,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const USAGE =
  'usage: show-domains <account> <user> [profile|all]  or  @<account>\n';

const seeded = () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'regex',
      level: 'profile',
      name: 'bad.com',
      profile: 'kids',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'acct.example.com',
      profile: '',
      user: '',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'blocked.example.com',
      profile: '',
      user: '',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'user.example.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  return ctx;
};

void test('show-domains all levels', async () => {
  const ctx = seeded();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'own domains · a1x/liisa',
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
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  // single-level form titles "own domains · <label>"
  assert.equal(
    stdoutText(out),
    'own domains · a1x/liisa/kids · 1\n  deny *.bad.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x'], io2), 0);
  assert.equal(
    stdoutText(out2),
    'own domains · @a1x · 2\n  allow acct.example.com\n  deny blocked.example.com\n',
  );
  // an unknown user pair fails the resolution
  const { err: err2b, io: io2b } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost'], io2b), 1);
  assert.equal(stderrText(err2b), 'user not found: a1x/ghost\n');
  // a domain argument is refused with the usage line
  const { err: err3, io: io3 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'a.com'], io3),
    1,
  );
  assert.equal(stderrText(err3), USAGE);
  // an INVALID domain reports its parse error first (own_args order)
  const { err: err4, io: io4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'bad_domain!'], io4),
    1,
  );
  assert.equal(stderrText(err4), 'invalid domain: bad_domain!\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io5), 1);
  assert.equal(stderrText(err5), USAGE);
});

void test('show-domains empty own_domains → none sections', async () => {
  // no own rows → every section degrades to "· 0" / "  none" like the
  // failed gravity read did (listOwnDomains' empty list)
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(
    stdoutText(out),
    'own domains · a1x/liisa\n' +
      'user (all profiles) · 0\n' +
      '  none\n' +
      'profile default · 0\n' +
      '  none\n' +
      'profile kids · 0\n' +
      '  none\n' +
      'account @a1x · 0\n' +
      '  none\n',
  );
});
