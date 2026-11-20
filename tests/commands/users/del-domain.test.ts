// Tests for commands/users/del-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
  openStore,
  readStore,
} from '../../../core/store/db.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  ownWriter,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('del-domain', async () => {
  const { ctx } = fixtureCtx();
  // the store mirror rows the delete should remove — both actions of
  // the same name+kind, plus an unrelated row that must survive
  const seed = openStore(ctx.dataDb);
  try {
    for (const action of ['allow', 'deny'] as const) {
      insertOwnDomainRow(seed, {
        action,
        comment: 'own',
        kind: 'exact',
        level: 'profile',
        name: 'example.com',
        target: 'a1x_liisa/default',
      });
    }
    insertOwnDomainRow(seed, {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    });
  } finally {
    seed.close();
  }
  const { runner, txns } = ownWriter({ count: '3\n' });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'removed: example.com from a1x_liisa/default\n');
  assert.equal(errText(err), '');
  assert.ok(txns[0]?.includes('BEGIN;'));
  assert.ok(txns[0]?.includes('COMMIT;'));
  // roadmap 2b A2 — both store actions of the name+kind went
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
  // no matching rule → 'no own rule' (own_del's || context); a store
  // orphan is still cleaned even though the command reports failure
  const orphan = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(orphan, {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/default',
    });
  } finally {
    orphan.close();
  }
  const { runner: r2 } = ownWriter({ count: '0\n' });
  ctx.runner = r2;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], i2),
    1,
  );
  assert.equal(
    errText(e2),
    'no own rule for example.com at a1x_liisa/default (see show-domains)\n',
  );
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
  // usage / resolution errors
  const { runner: r3 } = ownWriter();
  ctx.runner = r3;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i3), 1);
  assert.equal(
    errText(e3),
    'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], i4), 1);
  assert.equal(
    errText(e4),
    'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(errText(e5), 'unknown account: ghost\n');
  // a failing own_db inside own_del reads as "no rule" (non-strict)
  const { runner: r4 } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r4;
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], i6),
    1,
  );
  assert.equal(
    errText(e6),
    'no own rule for example.com at a1x_liisa/default (see show-domains)\n',
  );
});
