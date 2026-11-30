// Tests for commands/users/set-threats.ts — exact stdout/stderr/exit code
// via runMain.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/set-threats.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { getProfileRow } from '../../../core/store/entities.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('set-threats on/off with threatDrop', async () => {
  const { ctx } = fixtureCtx({
    threats: {
      '2026-11-13':
        '10:00:00 a1x_liisa default liisa.example.com\n' +
        '10:00:01 a1x_matti default matti.example.com\n' +
        '10:00:02 _all default all.example.com\n',
      '2026-11-14': '10:00:03 a1x_matti default today.example.com\n',
    },
  });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['matti', 'off'], io), 0);
  assert.equal(stdoutText(out), 'threats for a1x_matti: off\n');
  assert.equal(stderrText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x_matti', 'default')?.threatlogOff, true);
  } finally {
    db.close();
  }
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-13.log'), 'utf8'),
    '10:00:00 a1x_liisa default liisa.example.com\n' +
      '10:00:02 _all default all.example.com\n',
  );
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-14.log'), 'utf8'),
    '10:00:03 a1x_matti default today.example.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['matti', 'on'], io2), 0);
  assert.equal(stdoutText(out2), 'threats for a1x_matti: on\n');
  const db2 = openStore(ctx.dataDb);
  try {
    assert.equal(
      getProfileRow(db2, 'a1x_matti', 'default')?.threatlogOff,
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
  assert.equal(stderrText(err), 'usage: set-threats <user> on|off\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'yes'], io2), 1);
  assert.equal(stderrText(err2), 'use on or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost', 'on'], io3), 1);
  assert.equal(stderrText(err3), 'user not found: ghost\n');
});
