// Tests for commands/checks/debug-user.ts — output/exit through runMain;
// setDebug's own contract is in tests/core/dnsdist/debug.test.ts.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/debug-user.ts';
import { localHm } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('debug-user on/off lifecycle', async () => {
  const { ctx, dir } = fixtureCtx({
    debugLua:
      'return {\n  ["a1x_liisa"] = 1893456000,\n  ["b2y_anna"] = 1,\n}\n',
  });
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // 'b2y_anna' = 1 is long expired → dropped; liisa's own entry replaced
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '5'], io), 0);
  assert.equal(errText(err), '');
  const exp = Math.floor(NOW / 1000) + 5 * 60;
  assert.equal(
    outText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
  // 'off' removes the entry and deletes the RAM log
  const log = join(dir, 'debug', 'a1x_liisa.log');
  writeFileSync(log, 'query log\n');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'off'], io2), 0);
  assert.equal(outText(out2), 'debug off: a1x_liisa, log deleted\n');
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), 'return {\n}\n');
  assert.equal(existsSync(log), false);
});

void test('debug-user keeps other running entries + decimal minutes', async () => {
  const future = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    debugLua: `return {\n  ["b2y_anna"] = ${future},\n}\n`,
  });
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  // '010' is DECIMAL now (Q3 dropped the $(( )) octal quirk): 10 minutes
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '010'], io), 0);
  const exp = Math.floor(NOW / 1000) + 10 * 60;
  assert.equal(
    outText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  // anna's still-running entry kept, liisa appended after it
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["b2y_anna"] = ${future},\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
});

void test('debug-user errors', async () => {
  const { ctx } = fixtureCtx({
    usersLua: FIXTURE.usersLua.replace(
      '}\n',
      '  { user="nxd_public", profile="default", dl="d9", path="/p9", sni="pub.example.com", ecs="", acct="pub" },\n}\n',
    ),
  });
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: debug-user <user> [minutes|off]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '61'], io2), 1);
  assert.equal(errText(err2), 'minutes must be 1-60, or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['nxd_public', '5'], io3), 1);
  assert.equal(
    errText(err3),
    'debug mode is not allowed for nxd_public (shared public profiles)\n',
  );
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', '5'], io4), 1);
  assert.equal(errText(err4), 'user not found: ghost\n');
});
