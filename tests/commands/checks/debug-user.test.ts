// Tests for commands/checks/debug-user.ts — output/exit through runMain;
// setDebug's own contract is in tests/core/dnsdist/debug.test.ts.

import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/debug-user.ts';
import { localHm } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
  storeDebugRows,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('debug-user on/off lifecycle', async () => {
  const { ctx, dir } = fixtureCtx({
    rows: {
      debug: [
        { epoch: '1893456000', user: 'a1x_liisa' },
        { epoch: '1', user: 'b2y_anna' },
      ],
    },
  });
  const { runner } = makeRunner({});
  ctx.deps.runner = runner;
  // 'b2y_anna' = 1 is long expired → dropped; liisa's own entry replaced
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '5'], io), 0);
  assert.equal(stderrText(err), '');
  const exp = Math.floor(NOW / 1000) + 5 * 60;
  assert.equal(
    stdoutText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  assert.deepEqual(storeDebugRows(ctx), [
    { epoch: String(exp), user: 'a1x_liisa' },
  ]);
  // 'off' removes the entry and deletes the RAM log
  const log = join(dir, 'debug', 'a1x_liisa.log');
  writeFileSync(log, 'query log\n');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'off'], io2), 0);
  assert.equal(stdoutText(out2), 'debug off: a1x_liisa, log deleted\n');
  assert.equal(existsSync(log), false);
});

void test('debug-user keeps other running entries + decimal minutes', async () => {
  const future = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    rows: { debug: [{ epoch: String(future), user: 'b2y_anna' }] },
  });
  const { runner } = makeRunner({});
  ctx.deps.runner = runner;
  // '010' is DECIMAL now (Q3 dropped the $(( )) octal quirk): 10 minutes
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '010'], io), 0);
  const exp = Math.floor(NOW / 1000) + 10 * 60;
  assert.equal(
    stdoutText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  // anna's still-running entry kept, liisa appended after it
  assert.deepEqual(storeDebugRows(ctx), [
    { epoch: String(future), user: 'b2y_anna' },
    { epoch: String(exp), user: 'a1x_liisa' },
  ]);
});

void test('debug-user errors', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        ...FIXTURE.profiles,
        {
          acct: 'pub',
          dl: 'd9',
          profile: 'default',
          sni: 'pub.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'nxd_public',
        },
      ],
    },
  });
  const { runner } = makeRunner({});
  ctx.deps.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: debug-user <user> [minutes|off]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', '61'], io2), 1);
  assert.equal(stderrText(err2), 'minutes must be 1-60, or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['nxd_public', '5'], io3), 1);
  assert.equal(
    stderrText(err3),
    'debug mode is not allowed for nxd_public (shared public profiles)\n',
  );
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', '5'], io4), 1);
  assert.equal(stderrText(err4), 'user not found: ghost\n');
});
