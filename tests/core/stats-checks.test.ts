// Tests for core/stats.ts (stats.inc:8-16 port) and core/checks/*
// (check-since.inc, ratelimit.inc read sides).
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { readRatelimit } from '../../core/checks/ratelimit.ts';
import { checkSince } from '../../core/checks/since.ts';
import {
  isStatsDayName,
  isStatsGlobName,
  statsAllTime,
  statsDayFiles,
  statsDrop,
  statsSum,
  trimStats,
} from '../../core/stats.ts';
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

void test('stats name matchers', () => {
  // public-stats.sh:12 grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.stats$'
  assert.equal(isStatsDayName('2026-11-14.stats'), true);
  assert.equal(isStatsDayName('wxyz-ab-cd.stats'), false);
  assert.equal(isStatsDayName('2026-11-14.stats.bak'), false);
  // the ????-??-??.stats glob: 16 chars, '-' at 4 and 7, .stats tail
  assert.equal(isStatsGlobName('2026-11-14.stats'), true);
  assert.equal(isStatsGlobName('wxyz-ab-cd.stats'), true); // '?' = any char
  assert.equal(isStatsGlobName('backup.stats'), false);
  assert.equal(isStatsGlobName('2026-11-14.stats.bak'), false);
});

void test('statsAllTime (public-stats.sh:21)', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '0000-00-00': '_all 1 0\n', // glob match (old day name)
        // no trailing newline → cat merges it with the next file's first
        // record, exactly like the bash pipeline's single awk stream
        '2026-11-13': '_all 100 5',
        '2026-11-14': 'x 1 2\n_all 7 2\n_all onlywords\n',
        backup: '_all 999 999\n', // 12 chars → glob does not match
        'wxyz-ab-cd': '_all 2 0\n', // glob match, not a strict day name
      },
    },
    NOW,
  );
  // merged first record '_all 100 5x 1 2' → q+=100, b+=awkNum('5x')=5;
  // '_all 7 2' → +7/+2; '_all onlywords' → +0/+0 (awk coercion)
  assert.deepEqual(statsAllTime(ctx), { blocked: 7, queries: 110 });
});

void test('trimStats (trim-stats.sh:7-14)', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '0000-00-00': '_all 5 1\na/b 10 2\nc/d 3 0\n',
        '2020-01-01': '_all 1 1\n', // only _all rows → untouched
        '2026-08-15': 'x/y 1 1\n', // older than keepRows, no _all → emptied
        '2026-08-16': 'x/y 1 1\n', // == keepRows (90d before NOW) → kept
        '2026-11-14': 'x/y 1 1\n_all 9 9\n', // recent → untouched
      },
    },
    NOW,
  );
  trimStats(ctx, NOW);
  const read = (ymd: string) =>
    readFileSync(join(ctx.statsDir, `${ymd}.stats`), 'utf8');
  assert.equal(read('0000-00-00'), '_all 5 1\n');
  assert.equal(read('2020-01-01'), '_all 1 1\n');
  assert.equal(read('2026-08-15'), '');
  assert.equal(read('2026-08-16'), 'x/y 1 1\n');
  assert.equal(read('2026-11-14'), 'x/y 1 1\n_all 9 9\n');
});

// stats.inc:20-27 — stats_drop removes ^user/[a-z0-9]+ rows from past
// days' files; today's file and non-matching files stay untouched.
void test('statsDrop (stats.inc:20-27)', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-12': 'a1x_liisa/default 10 1\na1x_liisa/kids 2 0\n_all 5 1\n',
        '2026-11-13': 'a1x_liisa/default 20 2\nb2y_anna/default 5 0\n',
        '2026-11-14': 'a1x_liisa/default 30 3\n', // today → untouched
      },
    },
    NOW,
  );
  statsDrop(ctx, 'a1x_liisa', NOW);
  const read = (ymd: string) =>
    readFileSync(join(ctx.statsDir, `${ymd}.stats`), 'utf8');
  assert.equal(read('2026-11-12'), '_all 5 1\n');
  assert.equal(read('2026-11-13'), 'b2y_anna/default 5 0\n');
  assert.equal(read('2026-11-14'), 'a1x_liisa/default 30 3\n');
});

void test('statsDrop edges', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-13': 'a1x_liisa/default 20 2\n', // only matching rows → emptied
        '2026-11-14': 'a1x_liisa/default 30 3\n',
      },
    },
    NOW,
  );
  // a file with no matching rows is skipped entirely (grep -qE guard)
  writeFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'x/y 1 1\n');
  statsDrop(ctx, 'a1x_liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'utf8'),
    'x/y 1 1\n',
  );
  // dotfiles are never globbed (*.stats does not match .foo.stats)
  writeFileSync(join(ctx.statsDir, '.hidden.stats'), 'a1x_liisa/d 1 1\n');
  statsDrop(ctx, 'a1x_liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '.hidden.stats'), 'utf8'),
    'a1x_liisa/d 1 1\n',
  );
  // missing stats dir → empty glob → no-op, no throw
  const { ctx: ctx2 } = makeCtx({}, NOW);
  rmSync(ctx2.statsDir, { recursive: true });
  statsDrop(ctx2, 'a1x_liisa', NOW);
});
