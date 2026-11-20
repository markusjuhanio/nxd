// Tests for commands/users/add-user.ts — exact stdout/stderr/exit code
// via runMain. The add-profile summary keeps its `| head -n 4` cut (the
// URLs stay hidden) but NOT its exit-code masking: a failed add now
// propagates (decision 2026-11-17).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { main } from '../../../commands/users/add-user.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { parseAccountRows } from '../../../core/store/import.ts';
import {
  bin,
  cpHandler,
  doh200,
  errText,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  installHandler,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  outText,
  piFake,
  seedStore,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

const lifeCtx = (ctx: ServerContext, fetchFn = piFake().fetchFn) => {
  ctx.dohProbe = doh200;
  ctx.piFetch = fetchFn;
  ctx.sleep = noSleep;
};

void test('add-user both arg forms and qps', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // applyLimit rewrites the existing limits.lua via atomicRewrite (no
  // install spawn there); updateProfile's file installs no-op on the
  // fake smime output; the bundle's own install steps run for real
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dig]: () => ({ stdout: '192.0.2.1\n' }),
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('changes()')) {
        return { stdout: '0\n' };
      }
      if (sql.includes('select count')) {
        return { stdout: '0\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  lifeCtx(ctx);
  // <account> <name> [qps] → a1x_newbie, qps 75 → rate limit applied
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'newbie', '75'], io), 0);
  assert.equal(errText(err), '');
  const text = outText(out);
  // first 4 add-profile lines only (head -n 4), then rate-limit, then hint
  assert.ok(text.includes('profile default added to user a1x_newbie'));
  assert.ok(text.includes('DoT test: 192.0.2.1\n'));
  assert.ok(!text.includes('DoH:     '));
  assert.ok(text.includes('limit for a1x_newbie: 75 qps per profile\n'));
  assert.ok(text.includes('show links: show-profile a1x_newbie default\n'));
  assert.ok(readFileSync(ctx.usersLua, 'utf8').includes('user="a1x_newbie"'));
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_newbie = 75'));
  // <acct_name> [qps] form, qps 0 → no rate-limit call
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx2.runner = runner;
  lifeCtx(ctx2);
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx2, ['a1x_quiet', '0'], i2), 0);
  const text2 = outText(o2);
  assert.ok(!text2.includes('limit for'));
  assert.ok(text2.includes('show links: show-profile a1x_quiet default\n'));
});

void test('add-user validation and quota errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: add-user <id> [qps]  or  add-user <account> <name> [qps]\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x'], io), 1); // needs name
  assert.equal(errText(err).includes('usage: add-user'), true);
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'Bad_Name'], io), 1);
  assert.equal(
    errText(err),
    'name: a-z and 0-9, start with a letter, max 16 chars\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'ok', 'x'], io), 1);
  assert.equal(errText(err), 'limit must be a number\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(errText(err), 'user already exists: a1x_liisa\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['ghost', 'x'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
  // user limit: b2y has b2y_anna (1 user); max_users=1 → reached
  // (account quotas live in the store since b2-2 — seed a tight row set)
  const tight = fixtureRows({
    accounts: parseAccountRows(
      FIXTURE.accountsLua.replace('max_users=3', 'max_users=1'),
    ),
  });
  const { ctx: ctx2 } = fixtureCtx();
  seedStore(ctx2, tight);
  ctx2.runner = lifeRunner().runner;
  lifeCtx(ctx2);
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx2, ['b2y', 'new'], i2), 1);
  assert.equal(errText(e2), 'user limit reached for b2y (1/1)\n');
});

void test('add-user propagates the add-profile failure (no more masking)', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: () => ({}),
  });
  ctx.runner = runner;
  ctx.dohProbe = () =>
    Promise.reject(new ExecError({ argv: ['curl'], code: 7, signal: null }));
  ctx.piFetch = piFake().fetchFn;
  ctx.sleep = noSleep;
  const { err, io, out } = makeIo();
  // dohProbe throws → addProfile restores users.lua and throws; add-user
  // STOPS: no rate-limit attempt (the old 'no such user' follow-on is
  // gone), no output lines, exit 1 with the wrapped message
  assert.equal(await runMain(main, ctx, ['a1x', 'boom', '10'], io), 1);
  assert.equal(errText(err), 'failed, restoring old files\n');
  assert.ok(!readFileSync(ctx.usersLua, 'utf8').includes('a1x_boom'));
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('a1x_boom'));
  assert.equal(outText(out), '');
});
