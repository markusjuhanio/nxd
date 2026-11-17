// Tests for core/users/add-user.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { addUser } from '../../../core/users/add-user.ts';
import {
  bin,
  cpHandler,
  doh200,
  errText,
  FIXTURE,
  fixtureCtx,
  installHandler,
  LIFE_USERS,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  outText,
  piFake,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('add-user both arg forms and qps', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // install: applyLimit's tmp→limits.lua must REALLY land (asserted
  // below); updateProfile's install -d/file calls stay no-ops like
  // profileRunner — its openssl smime output never exists on disk
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dig]: () => ({ stdout: '192.0.2.1\n' }),
    [bin.dnsdist]: () => ({}),
    [bin.install]: (argv) =>
      argv.at(-1) === ctx.limitsLua ? installHandler(argv) : {},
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
  const { fetchFn } = piFake();
  const deps = { dohProbe: doh200, piFetch: fetchFn, sleep: noSleep };
  // <account> <name> [qps] → a1x_newbie, qps 75 → rate limit applied
  const { err, io, out } = makeIo();
  assert.equal(await addUser(ctx, ['a1x', 'newbie', '75'], io, deps), 0);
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
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await addUser(ctx2, ['a1x_quiet', '0'], i2, deps), 0);
  const text2 = outText(o2);
  assert.ok(!text2.includes('limit for'));
  assert.ok(text2.includes('show links: show-profile a1x_quiet default\n'));
});

void test('add-user validation and quota errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addUser(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: add-user <id> [qps]  or  add-user <account> <name> [qps]\n',
  );
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x'], io), 1); // account form needs name
  assert.equal(errText(err).includes('usage: add-user'), true);
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'Bad_Name'], io), 1);
  assert.equal(
    errText(err),
    'name: a-z and 0-9, start with a letter, max 16 chars\n',
  );
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'ok', 'x'], io), 1);
  assert.equal(errText(err), 'limit must be a number\n');
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(errText(err), 'user already exists: a1x_liisa\n');
  err.length = 0;
  assert.equal(await addUser(ctx, ['ghost', 'x'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
  // user limit: b2y has b2y_anna (1 user); max_users=1 → reached
  const tight = FIXTURE.accountsLua.replace('max_users=3', 'max_users=1');
  const { ctx: ctx2 } = fixtureCtx({ accountsLua: tight });
  ctx2.runner = lifeRunner().runner;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await addUser(ctx2, ['b2y', 'new'], i2), 1);
  assert.equal(errText(e2), 'user limit reached for b2y (1/1)\n');
});

void test('add-user masks add-profile failure like head -n 4', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // dohProbe throws → addProfile restores + exits 7; the pipeline masks
  // the code (head exits 0) → rate-limit still runs and fails 'no such
  // user' because the row was restored → add-user exits 1 like bash
  const { ExecError } = await import('../../../core/runtime/exec.ts');
  assert.equal(
    await addUser(ctx, ['a1x', 'boom', '10'], io, {
      dohProbe: () =>
        Promise.reject(
          new ExecError({ argv: ['curl'], code: 7, signal: null }),
        ),
      piFetch: piFake().fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.ok(errText(err).includes('failed, restoring old files'));
  assert.ok(errText(err).includes('no such user: a1x_boom'));
  assert.ok(!readFileSync(ctx.usersLua, 'utf8').includes('a1x_boom'));
  assert.equal(outText(out), '');
});
