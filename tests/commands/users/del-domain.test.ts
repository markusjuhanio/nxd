// Tests for commands/users/del-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import {
  fixtureCtx,
  makeIo,
  ownRows,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const USAGE =
  'usage: del-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>\n';

void test('del-domain', async () => {
  const { ctx } = fixtureCtx();
  // the delete removes both actions of the same name+kind; an
  // unrelated row must survive
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      profile: 'default',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      profile: 'default',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(
    stdoutText(out),
    'removed: example.com from a1x/liisa/default\n',
  );
  assert.equal(stderrText(err), '');
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  // no matching rule → 'no own rule'; the store count gate means a
  // second run on the same name reads the same way
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], i2),
    1,
  );
  assert.equal(
    stderrText(e2),
    'no own rule for example.com at a1x/liisa/default (see show-domains)\n',
  );
});

void test('del-domain errors', async () => {
  const { ctx } = fixtureCtx();
  // usage / resolution errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i3), 1);
  assert.equal(stderrText(e3), USAGE);
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], i4), 1);
  assert.equal(stderrText(e4), USAGE);
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(stderrText(e5), 'unknown account: ghost\n');
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'ghost', 'default', 'x.com'], i6),
    1,
  );
  assert.equal(stderrText(e6), 'user not found: a1x/ghost\n');
});
