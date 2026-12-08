// Tests for commands/users/set-stats.ts — exact stdout/stderr/exit code
// via runMain.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/set-stats.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { getProfileRow } from '../../../core/store/tables/users.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('set-stats on/off with deleteUserStatsRows', async () => {
  const { ctx } = fixtureCtx({
    stats: {
      '2026-11-13': 'a1x/liisa/default 20 2\na1x/matti/default 7 1\n_all 9 3\n',
      '2026-11-14': 'a1x/liisa/default 30 3\n', // today → kept
    },
  });
  const { err, io, out } = makeIo();
  // matti already has stats=false; 'off' re-adds it and drops history
  assert.equal(await runMain(main, ctx, ['a1x', 'matti', 'off'], io), 0);
  assert.equal(stdoutText(out), 'stats for a1x/matti: off\n');
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x', 'matti', 'default')?.statsOff, true);
  } finally {
    db.close();
  }
  // past-day rows for a1x_matti gone; _all and other users kept; today kept
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'utf8'),
    'a1x/liisa/default 20 2\n_all 9 3\n',
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-14.stats'), 'utf8'),
    'a1x/liisa/default 30 3\n',
  );
  // 'on' strips stats=false again
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'matti', 'on'], io2), 0);
  assert.equal(stdoutText(out2), 'stats for a1x/matti: on\n');
  const db2 = openStore(ctx.dataDb);
  try {
    assert.equal(
      getProfileRow(db2, 'a1x', 'matti', 'default')?.statsOff,
      false,
    );
  } finally {
    db2.close();
  }
});

void test('set-stats errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: set-stats <account> <user> on|off\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'yes'], io2), 1);
  assert.equal(stderrText(err2), 'use on or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost', 'on'], io3), 1);
  assert.equal(stderrText(err3), 'user not found: a1x/ghost\n');
});
