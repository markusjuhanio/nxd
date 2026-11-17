// Tests for core/dnsdist/usage.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { usageReport } from '../../../core/dnsdist/usage.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('usage', () => {
  const stats = {
    '2026-11-14':
      'a1x_liisa/default 1000 100\n' +
      'a1x_liisa/kids 500 50\n' +
      'a1x_matti/default 999 99\n' +
      'b2y_anna/default 250 25\n' +
      '_all 2000 300\n',
  };
  const { ctx } = fixtureCtx({ ratelimitStats: 'ip=10\nu1=5\n', stats });
  const { err, io, out } = makeIo();
  assert.equal(usageReport(ctx, [], io), 0);
  assert.equal(errText(err), '');
  const text = outText(out);
  assert.ok(text.startsWith('USAGE · today\n\nUSERS\n'));
  assert.ok(text.includes('TOTAL\n'));
  assert.ok(text.includes('LIMITS · 15 refused\n'));
  // stats-off profile keeps its account totals but prints dashes
  assert.ok(text.includes('a1x_matti/default (stats off)'));
  // account order: a1x (2499) before b2y (250)
  assert.ok(text.indexOf('· a1x\n') < text.indexOf('· b2y\n'));
});

void test('usage args and windows', () => {
  const { ctx } = fixtureCtx({ stats: { '2026-11-14': '_all 1 0\n' } });
  const { err, io } = makeIo();
  assert.equal(usageReport(ctx, ['abc'], io), 1);
  assert.equal(errText(err), 'days must be a number, at least 1\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(usageReport(ctx, ['0'], io2), 1);
  assert.equal(errText(err2), 'days must be a number, at least 1\n');
  // no stats files at all → "(no data)"
  const { ctx: ctx2 } = fixtureCtx();
  const { io: io3, out: out3 } = makeIo();
  assert.equal(usageReport(ctx2, [], io3), 0);
  assert.ok(outText(out3).startsWith('USAGE · today (no data)\n'));
  // LIMITS · none when the stats file is absent/zero
  assert.ok(outText(out3).includes('LIMITS · none\n'));
});
