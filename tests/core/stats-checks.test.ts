// Tests for core/stats.ts (stats.inc:8-16 port) and core/checks/*
// (check-since.inc, ratelimit.inc read sides).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readRatelimit } from '../../core/checks/ratelimit.ts';
import { checkSince } from '../../core/checks/since.ts';
import { statsDayFiles, statsSum } from '../../core/stats.ts';
import { makeCtx } from '../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('statsDayFiles / statsSum', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-12': 'a1x_liisa/default 10 1\n_all 100 5\n',
        '2026-11-13': 'a1x_liisa/default 20 2\nb2y_anna/default 5 0\n',
        '2026-11-14': 'a1x_liisa/default 30 3\n',
      },
    },
    NOW,
  );
  const files = statsDayFiles(ctx, 3, NOW);
  assert.deepEqual(
    files.map((f) => f.ymd),
    ['2026-11-14', '2026-11-13', '2026-11-12'],
  );
  const sums = statsSum(ctx, 3, NOW);
  assert.deepEqual(sums.get('a1x_liisa/default'), {
    blocked: 6,
    queries: 60,
  });
  assert.deepEqual(sums.get('b2y_anna/default'), {
    blocked: 0,
    queries: 5,
  });
  assert.deepEqual(sums.get('_all'), { blocked: 5, queries: 100 });
  // missing days are simply absent; NF != 3 lines are ignored (awk parity)
  const { ctx: ctx2 } = makeCtx(
    { stats: { '2026-11-14': 'k 1 2 3\nk2 4\n\n_all 7 1\n' } },
    NOW,
  );
  const s2 = statsSum(ctx2, 1, NOW);
  assert.deepEqual(s2.get('_all'), { blocked: 1, queries: 7 });
  assert.equal(s2.has('k'), false);
  assert.equal(s2.has('k2'), false);
});

void test('statsSum awk numeric coercion', () => {
  const { ctx } = makeCtx(
    { stats: { '2026-11-14': 'k 12abc 2.5\nk 1e2 3\n' } },
    NOW,
  );
  const s = statsSum(ctx, 1, NOW);
  // awk: "12abc" → 12, "2.5" → 2.5, "1e2" → 100
  assert.deepEqual(s.get('k'), { blocked: 5.5, queries: 112 });
});

void test('checkSince', () => {
  const nowSec = Math.floor(NOW / 1000);
  // no reset file → 24 h ago
  const { ctx } = makeCtx({}, NOW);
  const s1 = checkSince(ctx, nowSec);
  assert.equal(s1.sinceSec, nowSec - 86400);
  // reset newer than 24 h ago wins
  const { ctx: ctx2 } = makeCtx({ checkReset: `${nowSec - 3600}\n` }, NOW);
  assert.equal(checkSince(ctx2, nowSec).sinceSec, nowSec - 3600);
  // older reset loses
  const { ctx: ctx3 } = makeCtx({ checkReset: `${nowSec - 90000}\n` }, NOW);
  assert.equal(checkSince(ctx3, nowSec).sinceSec, nowSec - 86400);
  // non-integer content is ignored like the bash 2>/dev/null test
  const { ctx: ctx4 } = makeCtx({ checkReset: 'garbage\n' }, NOW);
  assert.equal(checkSince(ctx4, nowSec).sinceSec, nowSec - 86400);
});

void test('readRatelimit', () => {
  const { ctx } = makeCtx(
    { ratelimitStats: 'ip=10\nu1=5\n@a1x=3\nu2=bad\nnoequals\n' },
    NOW,
  );
  const r = readRatelimit(ctx);
  assert.equal(r.ip, 10);
  assert.equal(r.user, 8); // 5 + 3 + 0(bad) + 0(noequals)
  // sort -rn: 10 ip first, then 5, 3; the two zero rows fall to the
  // last-resort whole-line compare which honors -r → byte-DESCENDING
  assert.deepEqual(r.entries, [
    { key: 'ip', value: '10' },
    { key: 'u1', value: '5' },
    { key: '@a1x', value: '3' },
    { key: 'u2', value: 'bad' },
    // awk $1 of ' noequals' is 'noequals', $2 empty → value/key swap
    { key: '', value: 'noequals' },
  ]);
  // missing file → zeros, no rows (bash [ -r ] guard)
  const { ctx: ctx2 } = makeCtx({}, NOW);
  const r2 = readRatelimit(ctx2);
  assert.deepEqual(r2, { entries: [], ip: 0, user: 0 });
});

void test('readRatelimit key=value edge (awk -F= $1/$2)', () => {
  const { ctx } = makeCtx(
    // $2 is only up to the SECOND '='; a third field is dropped by awk
    { ratelimitStats: 'k=7=extra\nip=4\n' },
    NOW,
  );
  const r = readRatelimit(ctx);
  assert.equal(r.ip, 4);
  assert.equal(r.user, 7);
  assert.deepEqual(r.entries[0], { key: 'k', value: '7' });
  assert.deepEqual(r.entries[1], { key: 'ip', value: '4' });
});
