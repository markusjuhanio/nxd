// Tests for commands/users/del-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import {
  errText,
  fixtureCtx,
  makeIo,
  outText,
  ownRows,
} from '../../helpers.ts';

const USAGE =
  'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>  or  service <domain>\n';

void test('del-domain', async () => {
  const { ctx } = fixtureCtx();
  // the delete removes both actions of the same name+kind; an
  // unrelated row must survive
  ownRows(ctx, [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/default',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/default',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    },
  ]);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'removed: example.com from a1x_liisa/default\n');
  assert.equal(errText(err), '');
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    },
  ]);
  // no matching rule → 'no own rule' (own_del's || context); the store
  // count gate means a second run on the same name reads the same way
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], i2),
    1,
  );
  assert.equal(
    errText(e2),
    'no own rule for example.com at a1x_liisa/default (see show-domains)\n',
  );
});

void test('del-domain service level and errors', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'svc.example',
      target: '',
    },
  ]);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['service', 'svc.example'], io), 0);
  assert.equal(outText(out), 'removed: svc.example from service\n');
  assert.equal((readStore(ctx.dataDb, listOwnDomainRows) ?? []).length, 0);
  // usage / resolution errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i3), 1);
  assert.equal(errText(e3), USAGE);
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], i4), 1);
  assert.equal(errText(e4), USAGE);
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(errText(e5), 'unknown account: ghost\n');
});
