// Tests for commands/users/allow-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1 — a row in own_domains IS the rule).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/allow-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import {
  errText,
  fixtureCtx,
  inText,
  makeIo,
  outText,
  ownRows,
} from '../../helpers.ts';

const USAGE =
  'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>\n';

const auditLog = (ctx: { adminAuditDir: string }): string => {
  return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
};

void test('allow-domain profile level', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'allowed: example.com for a1x_liisa/default\n');
  assert.equal(errText(err), '');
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
  assert.ok(
    auditLog(ctx).includes(
      'own-domain allow profile a1x_liisa/default example.com',
    ),
  );
});

void test('allow-domain user and account levels', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'all', 'example.com'], io),
    0,
  );
  assert.equal(
    outText(out),
    'allowed: example.com for a1x_liisa (default and ads profiles)\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'example.com'], io2), 0);
  assert.equal(
    outText(out2),
    'allowed: example.com for @a1x (default and ads profiles)\n',
  );
  // the store carries one row per level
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
  // 'n' → cancelled, no store write
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true);
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'example.com'], io),
    1,
  );
  assert.equal(outText(out), 'cancelled\n');
  assert.ok(errText(err).includes('bypasses kids protection'));
  assert.equal((readStore(ctx.dataDb, listOwnDomainRows) ?? []).length, 0);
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
    await runMain(main, ctx, ['liisa', 'kids', 'x.example'], io3),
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
  // the 200-row cap counts allow+deny together at profile level
  ownRows(
    ctx,
    Array.from({ length: 200 }, (_, i) => ({
      action: 'allow' as const,
      comment: 'own',
      kind: 'exact' as const,
      level: 'profile' as const,
      name: `d${i}.example.com`,
      target: 'a1x_liisa/default',
    })),
  );
  const { err, io } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'default', 'example.com'], io),
    1,
  );
  assert.equal(
    errText(err),
    'rule limit reached (200) for a1x_liisa/default\n',
  );
  // service is deny-only (a service allow would bypass threat blocking)
  const { err: e0, io: i0 } = makeIo();
  assert.equal(await runMain(main, ctx, ['service', 'x.com'], i0), 1);
  assert.equal(errText(e0), 'service rules are deny-only\n');
  // usage / resolution errors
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
});
