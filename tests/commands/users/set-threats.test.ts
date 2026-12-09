// Tests for commands/users/set-threats.ts — exact stdout/stderr/exit code
// via runMain.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/set-threats.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { getProfileRow } from '../../../core/store/tables/users.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('set-threats on/off with deleteUserThreatLogLines', async () => {
  const { ctx } = fixtureCtx({
    threats: {
      '2026-11-13':
        '10:00:00 a1x/liisa default liisa.example.com\n' +
        '10:00:01 a1x/matti default matti.example.com\n' +
        // legacy 'acct_user' key — no longer matched, stays in the file
        '10:00:04 a1x_matti default legacy.example.com\n' +
        '10:00:02 _all default all.example.com\n',
      '2026-11-14': '10:00:03 a1x/matti default today.example.com\n',
    },
  });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'matti', 'off'], io), 0);
  assert.equal(stdoutText(out), 'threats for a1x/matti: off\n');
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(
      getProfileRow(db, 'a1x', 'matti', 'default')?.threatlogOff,
      true,
    );
  } finally {
    db.close();
  }
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-13.log'), 'utf8'),
    '10:00:00 a1x/liisa default liisa.example.com\n' +
      '10:00:04 a1x_matti default legacy.example.com\n' +
      '10:00:02 _all default all.example.com\n',
  );
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-14.log'), 'utf8'),
    '10:00:03 a1x/matti default today.example.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'matti', 'on'], io2), 0);
  assert.equal(stdoutText(out2), 'threats for a1x/matti: on\n');
  const db2 = openStore(ctx.dataDb);
  try {
    assert.equal(
      getProfileRow(db2, 'a1x', 'matti', 'default')?.threatlogOff,
      false,
    );
  } finally {
    db2.close();
  }
});

void test('set-threats errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: set-threats <account> <user> on|off\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'yes'], io2), 1);
  assert.equal(stderrText(err2), 'use on or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost', 'on'], io3), 1);
  assert.equal(stderrText(err3), 'user not found: a1x/ghost\n');
});
