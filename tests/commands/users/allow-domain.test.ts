// Tests for commands/users/allow-domain.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a;
// store-only since C2-1 — a row in own_domains IS the rule).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/allow-domain.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import {
  FIXTURE,
  fixtureCtx,
  inText,
  makeIo,
  ownRows,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const USAGE =
  'usage: allow-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>\n';

const auditLog = (ctx: { adminAuditDir: string }): string => {
  return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
};

void test('allow-domain profile level', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(stdoutText(out), 'allowed: example.com for a1x/liisa/default\n');
  assert.equal(stderrText(err), '');
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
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
  ]);
  assert.ok(
    auditLog(ctx).includes(
      'own-domain allow profile a1x liisa default example.com',
    ),
  );
  // a duplicate insert reports 'already present', not 'allowed'
  const { err: e2, io: io2, out: out2 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], io2),
    0,
  );
  assert.equal(
    stdoutText(out2),
    'already present: example.com for a1x/liisa/default\n',
  );
  assert.equal(stderrText(e2), '');
});

void test('allow-domain user and account levels', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'all', 'example.com'], io),
    0,
  );
  assert.equal(
    stdoutText(out),
    'allowed: example.com for a1x/liisa (all profiles)\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', 'example.com'], io2), 0);
  assert.equal(
    stdoutText(out2),
    'allowed: example.com for @a1x (default and ads profiles)\n',
  );
  // the store carries one row per level
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'example.com',
      profile: '',
      user: '',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'example.com',
      profile: '',
      user: 'liisa',
    },
  ]);
});

void test('allow-domain kids/threat confirm', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        ...FIXTURE.profiles,
        {
          acct: 'a1x',
          dl: 'p-eeeeeeeeeeeeeeee',
          profile: 'threat',
          sni: 'eeeeeeeeeeeeeeee.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  // 'n' → cancelled, no store write
  const { err, io, out } = makeIo();
  io.stdin = inText('n\n', true);
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'example.com'], io),
    1,
  );
  assert.equal(stdoutText(out), 'cancelled\n');
  assert.ok(stderrText(err).includes('bypasses kids protection'));
  assert.equal((readStore(ctx.dataDb, listOwnDomainRows) ?? []).length, 0);
  // 'y' → proceeds
  const { io: io2, out: out2 } = makeIo();
  io2.stdin = inText('y\n', true);
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'example.com'], io2),
    0,
  );
  assert.equal(stdoutText(out2), 'allowed: example.com for a1x/liisa/kids\n');
  // the renamed threat profile asks the same confirm
  const { err: errT, io: ioT, out: outT } = makeIo();
  ioT.stdin = inText('n\n', true);
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'threat', 'example.com'], ioT),
    1,
  );
  assert.equal(stdoutText(outT), 'cancelled\n');
  assert.ok(stderrText(errT).includes('bypasses threat protection'));
  // IFS trim: '  yes  ' still matches ^[yY]([eE][sS])?$
  const { io: io3 } = makeIo();
  io3.stdin = inText('  yes  \n');
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'x.example'], io3),
    0,
  );
  // EOF → silent exit 1 like the bash read failure under set -e
  const { err: err4, io: io4, out: out4 } = makeIo();
  io4.stdin = inText('');
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'example.com'], io4),
    1,
  );
  assert.equal(stdoutText(out4), '');
  assert.equal(stderrText(err4), '');
});

void test('allow-domain errors and rule limit', async () => {
  const { ctx } = fixtureCtx();
  // the 200-row cap counts allow+deny together at profile level
  ownRows(
    ctx,
    Array.from({ length: 200 }, (_, i) => ({
      acct: 'a1x',
      action: 'allow' as const,
      comment: 'own',
      kind: 'exact' as const,
      level: 'profile' as const,
      name: `d${i}.example.com`,
      profile: 'default',
      user: 'liisa',
    })),
  );
  const { err, io } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], io),
    1,
  );
  assert.equal(
    stderrText(err),
    'rule limit reached (200) for a1x/liisa/default\n',
  );
  // usage / resolution errors
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i2), 1);
  assert.equal(stderrText(e2), USAGE);
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], i3), 1);
  assert.equal(stderrText(e3), USAGE);
  const { err: e4, io: i4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'ghost', 'default', 'x.com'], i4),
    1,
  );
  assert.equal(stderrText(e4), 'user not found: a1x/ghost\n');
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(stderrText(e5), 'unknown account: ghost\n');
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'bad_domain!'], i6),
    1,
  );
  assert.equal(stderrText(e6), 'invalid domain: bad_domain!\n');
});
