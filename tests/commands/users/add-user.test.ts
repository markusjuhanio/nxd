// Tests for commands/users/add-user.ts — exact stdout/stderr/exit code
// via runMain. The add-profile summary keeps its `| head -n 4` cut (the
// URLs stay hidden) but NOT its exit-code masking: a failed add now
// propagates (decision 2026-11-17).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { main } from '../../../commands/users/add-user.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  getProfileRow,
  getUserRow,
  listLimitRows,
} from '../../../core/store/entities.ts';
import {
  bin,
  cpHandler,
  doh200,
  dotIps,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  installHandler,
  LIFE_PROFILES,
  lifeRunner,
  makeIo,
  makeRunner,
  noSleep,
  opensslSeq,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const lifeCtx = (ctx: ServerContext) => {
  ctx.deps.dohProbe = doh200;
  ctx.deps.dotQuery = dotIps(['192.0.2.1']);
  ctx.deps.sleep = noSleep;
};

void test('add-user both arg forms and qps', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.deps.runner = runner;
  lifeCtx(ctx);
  // <account> <name> [qps] → a1x_newbie, qps 75 → rate limit applied
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'newbie', '75'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  // first 3 add-profile lines of EACH profile (head -n 4), then
  // rate-limit, then hint — add-user creates default + none
  assert.ok(text.includes('profile default added to user a1x_newbie'));
  assert.ok(text.includes('profile none added to user a1x_newbie'));
  assert.ok(text.includes('DoT test: 192.0.2.1\n'));
  assert.ok(!text.includes('DoH:     '));
  assert.ok(text.includes('limit for a1x_newbie: 75 qps per profile\n'));
  assert.ok(text.includes('show links: show-profile a1x_newbie default\n'));
  const db = openStore(ctx.dataDb);
  try {
    assert.ok(getUserRow(db, 'a1x_newbie') !== null);
    assert.ok(getProfileRow(db, 'a1x_newbie', 'default') !== null);
    assert.ok(getProfileRow(db, 'a1x_newbie', 'none') !== null);
    assert.equal(
      listLimitRows(db).find((l) => l.key === 'a1x_newbie')?.value,
      '75',
    );
  } finally {
    db.close();
  }
  // <acct_name> [qps] form, qps 0 → no rate-limit call
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx2.deps.runner = runner;
  lifeCtx(ctx2);
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx2, ['a1x_quiet', '0'], i2), 0);
  const text2 = stdoutText(o2);
  assert.ok(!text2.includes('limit for'));
  assert.ok(text2.includes('profile none added to user a1x_quiet\n'));
  assert.ok(text2.includes('show links: show-profile a1x_quiet default\n'));
});

void test('add-user accepts "service" as a plain name', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io, out } = makeIo();
  // the service own-domain level is gone — 'service' is a valid name
  assert.equal(await runMain(main, ctx, ['a1x', 'service'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    'profile default added to user a1x_service\n' +
      'DoH test: HTTP 200 (expected 200)\n' +
      'DoT test: 192.0.2.1\n' +
      'profile none added to user a1x_service\n' +
      'DoH test: HTTP 200 (expected 200)\n' +
      'DoT test: 192.0.2.1\n' +
      'limit for a1x_service: 50 qps per profile\n' +
      'show links: show-profile a1x_service default\n',
  );
});

void test('add-user validation and quota errors', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  lifeCtx(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: add-user <id> [qps]  or  add-user <account> <name> [qps]\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x'], io), 1); // needs name
  assert.equal(stderrText(err).includes('usage: add-user'), true);
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'Bad_Name'], io), 1);
  assert.equal(
    stderrText(err),
    'name: a-z and 0-9, start with a letter, max 16 chars\n',
  );
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'ok', 'x'], io), 1);
  assert.equal(stderrText(err), 'limit must be a number\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(stderrText(err), 'user already exists: a1x_liisa\n');
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['ghost', 'x'], io), 1);
  assert.equal(stderrText(err), 'unknown account: ghost\n');
  // user limit: b2y has b2y_anna (1 user); max_users=1 → reached
  // (account quotas live in the store — seed a tight row set)
  const tight = fixtureRows({
    accounts: [FIXTURE.accounts[0], { ...FIXTURE.accounts[1], maxUsers: '1' }],
  });
  const { ctx: ctx2 } = fixtureCtx();
  seedStore(ctx2, tight);
  ctx2.deps.runner = lifeRunner().runner;
  lifeCtx(ctx2);
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx2, ['b2y', 'new'], i2), 1);
  assert.equal(stderrText(e2), 'user limit reached for b2y (1/1)\n');
});

void test('add-user propagates the add-profile failure (no more masking)', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.deps.runner = runner;
  ctx.deps.dohProbe = () =>
    Promise.reject(new ExecError({ argv: ['curl'], code: 7, signal: null }));
  ctx.deps.sleep = noSleep;
  const { err, io, out } = makeIo();
  // dohProbe throws → addProfile restores the store rows and throws;
  // add-user STOPS: no rate-limit attempt (the old 'no such user'
  // follow-on is gone), no output lines, exit 1 with the wrapped message
  assert.equal(await runMain(main, ctx, ['a1x', 'boom', '10'], io), 1);
  assert.equal(stderrText(err), 'failed, restoring old files\n');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getUserRow(db, 'a1x_boom'), null);
    assert.ok(!listLimitRows(db).some((l) => l.key === 'a1x_boom'));
  } finally {
    db.close();
  }
  assert.equal(stdoutText(out), '');
});
