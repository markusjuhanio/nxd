// Tests for commands/users/usage.ts — exact stdout/stderr/exit code via
// runMain. The text checks moved from the rewritten
// tests/core/dnsdist/usage.test.ts; '08'/'010' are decimal now
// (core/commands split: no more bash octal parsing).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/usage.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('usage', async () => {
  const stats = {
    '2026-11-14':
      'a1x/liisa/default 1000 100 12\n' +
      'a1x/liisa/kids 500 50 5\n' +
      'a1x/matti/default 999 99 9\n' +
      'b2y/anna/default 250 25\n' +
      '_all 2000 300 30\n',
  };
  const { ctx } = fixtureCtx({ ratelimitStats: 'ip=10\nu1=5\n', stats });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('USAGE · today\n\nUSERS\n'));
  assert.ok(text.includes('queries · block · threat · account / profile\n'));
  assert.ok(text.includes('TOTAL\n'));
  assert.ok(text.includes('LIMITS · 15 refused\n'));
  // stats-off profile keeps its account totals but prints dashes
  assert.ok(
    text.includes('      - ·     - ·      - ·   a1x/matti/default (stats off)'),
  );
  assert.ok(
    text.includes('  2,000 ·   15% ·     30 · all (incl. stats off, deleted)'),
  );
  // account order: a1x (2499) before b2y (250)
  assert.ok(text.indexOf('· a1x\n') < text.indexOf('· b2y\n'));
});

void test('usage args and windows', async () => {
  const { ctx } = fixtureCtx({ stats: { '2026-11-14': '_all 1 0\n' } });
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['abc'], io), 1);
  assert.equal(stderrText(err), 'days must be a number, 1-3660\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['0'], io2), 1);
  assert.equal(stderrText(err2), 'days must be a number, 1-3660\n');
  // over the 3660-day cap — _all rows outlive the 90-day row trim
  const { err: errCap, io: ioCap } = makeIo();
  assert.equal(await runMain(main, ctx, ['4000'], ioCap), 1);
  assert.equal(stderrText(errCap), 'days must be a number, 1-3660\n');
  const { io: ioCap2, out: outCap2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['3660'], ioCap2), 0);
  assert.ok(stdoutText(outCap2).startsWith('USAGE · last 3660 days'));
  // no stats files at all → "(no data)"
  const { ctx: ctx2 } = fixtureCtx();
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx2, [], io3), 0);
  assert.ok(stdoutText(out3).startsWith('USAGE · today (no data)\n'));
  // LIMITS · none when the stats file is absent/zero
  assert.ok(stdoutText(out3).includes('LIMITS · none\n'));
});

void test('usage days are decimal, not bash-octal', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  // '08' was a bash octal error; decimal 8 now — the label keeps the raw arg
  assert.equal(await runMain(main, ctx, ['08'], io), 0);
  assert.ok(stdoutText(out).startsWith('USAGE · last 08 days (no data)\n'));
  const { io: io2, out: out2 } = makeIo();
  // '010' meant eight; now ten — still a valid window
  assert.equal(await runMain(main, ctx, ['010'], io2), 0);
  assert.ok(stdoutText(out2).startsWith('USAGE · last 010 days (no data)\n'));
});

void test('usage scoped to an account', async () => {
  const stats = {
    '2026-11-14':
      'a1x/liisa/default 1000 100\n' +
      'a1x/liisa/kids 500 50\n' +
      'a1x/matti/default 999 99\n' +
      'b2y/anna/default 250 25\n' +
      '_all 2000 300\n',
  };
  const { ctx } = fixtureCtx({
    ratelimitStats: 'ip=10\na1x/liisa/default=5\nb2y/anna/default=7\n',
    stats,
  });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['1', 'a1x'], io), 0);
  const text = stdoutText(out);
  // only the a1x account and its profiles print — b2y is scoped out
  assert.ok(text.includes('a1x/liisa/default'));
  assert.ok(!text.includes('b2y'));
  // TOTAL is the account's sums (2,499), not _all (2,000), with its own label
  assert.ok(text.includes('2,499'));
  assert.ok(!text.includes('2,000'));
  assert.ok(text.includes('total for a1x'));
  // LIMITS keeps only this account's refusal counter
  assert.ok(text.includes('LIMITS · 5 refused'));
});

void test('usage rejects an invalid account id', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['1', 'A1X'], io), 1);
  assert.equal(stderrText(err), 'invalid account ID: A1X\n');
});
