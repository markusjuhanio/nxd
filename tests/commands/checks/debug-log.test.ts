// Tests for commands/checks/debug-log.ts — header + tail through runMain;
// getDebugState's own contract is in tests/core/dnsdist/debug.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/debug-log.ts';
import { formatLocalTime } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const ESC = '\u001b';
const NOW = FIXTURE_NOW;
const TAIL_LINES =
  '12:00:01 default A example.com ok\n' +
  '12:00:02 default A bad.example.com blocked (ads)\n';

void test('debug-log', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    rows: { debug: [{ acct: 'a1x', epoch: String(exp), user: 'liisa' }] },
  });
  const { runner } = makeRunner({
    [programPaths.tail]: () => ({ stdout: TAIL_LINES }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    `debug log · a1x/liisa · until ${formatLocalTime(exp * 1000)} · ctrl+c to stop\n` +
      TAIL_LINES,
  );
});

void test('debug-log tty colors results', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    rows: { debug: [{ acct: 'a1x', epoch: String(exp), user: 'liisa' }] },
  });
  const { runner } = makeRunner({
    [programPaths.tail]: () => ({ stdout: TAIL_LINES }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo(true);
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(stderrText(err), '');
  // the header stays plain; tailed lines are wrapped by result
  assert.equal(
    stdoutText(out),
    `debug log · a1x/liisa · until ${formatLocalTime(exp * 1000)} · ctrl+c to stop\n` +
      `${ESC}[32m12:00:01 default A example.com ok${ESC}[0m\n` +
      `${ESC}[31m12:00:02 default A bad.example.com blocked (ads)${ESC}[0m\n`,
  );
});

void test('debug-log tty colors every result', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    rows: { debug: [{ acct: 'a1x', epoch: String(exp), user: 'liisa' }] },
  });
  const { runner } = makeRunner({
    [programPaths.tail]: () => ({
      stdout:
        '12:00:01 default A a.example.com ok\n' +
        '12:00:02 default A b.example.com blocked (ads)\n' +
        '12:00:03 default A c.example.com safesearch\n' +
        '12:00:04 default A d.example.com refused (limit)\n' +
        '12:00:05 default A e.example.com weird\n' +
        'garbage line\n',
    }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo(true);
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 0);
  assert.equal(stderrText(err), '');
  // known results wrap in their color; unknown + garbage stay plain
  assert.equal(
    stdoutText(out),
    `debug log · a1x/liisa · until ${formatLocalTime(exp * 1000)} · ctrl+c to stop\n` +
      `${ESC}[32m12:00:01 default A a.example.com ok${ESC}[0m\n` +
      `${ESC}[31m12:00:02 default A b.example.com blocked (ads)${ESC}[0m\n` +
      `${ESC}[33m12:00:03 default A c.example.com safesearch${ESC}[0m\n` +
      `${ESC}[35m12:00:04 default A d.example.com refused (limit)${ESC}[0m\n` +
      '12:00:05 default A e.example.com weird\n' +
      'garbage line\n',
  );
});

void test('debug-log errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: debug-log <account> <user>\n');
  const { err: err2, io: io2 } = makeIo();
  // no debug expiry → not on (even though the user exists)
  assert.equal(await runMain(main, ctx, ['a1x', 'matti'], io2), 1);
  assert.equal(
    stderrText(err2),
    'debug is not on for a1x/matti (start: debug-user a1x matti [minutes])\n',
  );
});
