// Tests for core/dnsdist/stats.ts — the stats port.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  dohDelta,
  dohDump,
  isStatsDayName,
  isStatsGlobName,
  statsAllTime,
  statsDayFiles,
  statsDrop,
  statsSum,
  trimStats,
} from '../../../core/dnsdist/stats.ts';
import { makeCtx } from '../../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('statsDayFiles / statsSum', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-12': 'a1x/liisa/default 10 1\n_all 100 5\n',
        '2026-11-13': 'a1x/liisa/default 20 2\nb2y/anna/default 5 0\n',
        '2026-11-14': 'a1x/liisa/default 30 3\n',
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
  assert.deepEqual(sums.get('a1x/liisa/default'), {
    blocked: 6,
    queries: 60,
  });
  assert.deepEqual(sums.get('b2y/anna/default'), {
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

void test('stats name matchers', () => {
  // grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.stats$'
  assert.equal(isStatsDayName('2026-11-14.stats'), true);
  assert.equal(isStatsDayName('wxyz-ab-cd.stats'), false);
  assert.equal(isStatsDayName('2026-11-14.stats.bak'), false);
  // the ????-??-??.stats glob: 16 chars, '-' at 4 and 7, .stats tail
  assert.equal(isStatsGlobName('2026-11-14.stats'), true);
  assert.equal(isStatsGlobName('wxyz-ab-cd.stats'), true); // '?' = any char
  assert.equal(isStatsGlobName('backup.stats'), false);
  assert.equal(isStatsGlobName('2026-11-14.stats.bak'), false);
});

void test('statsAllTime', () => {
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

void test('trimStats', () => {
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

// statsDrop removes acct/user/<profile> rows — plus the legacy
// acct_user/<profile> rows the retention window can still hold — from
// past days' files; today's file and non-matching files stay untouched.
void test('statsDrop', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-12': 'a1x/liisa/default 10 1\na1x_liisa/kids 2 0\n_all 5 1\n', // slash + legacy keys
        '2026-11-13': 'a1x/liisa/default 20 2\nb2y/anna/default 5 0\n',
        '2026-11-14': 'a1x/liisa/default 30 3\n', // today → untouched
      },
    },
    NOW,
  );
  statsDrop(ctx, 'a1x', 'liisa', NOW);
  const read = (ymd: string) =>
    readFileSync(join(ctx.statsDir, `${ymd}.stats`), 'utf8');
  assert.equal(read('2026-11-12'), '_all 5 1\n');
  assert.equal(read('2026-11-13'), 'b2y/anna/default 5 0\n');
  assert.equal(read('2026-11-14'), 'a1x/liisa/default 30 3\n');
});

void test('statsDrop edges', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-13': 'a1x/liisa/default 20 2\n', // only matching rows → emptied
        '2026-11-14': 'a1x/liisa/default 30 3\n',
      },
    },
    NOW,
  );
  // a file with no matching rows is skipped entirely (grep -qE guard)
  writeFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'x/y 1 1\n');
  statsDrop(ctx, 'a1x', 'liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'utf8'),
    'x/y 1 1\n',
  );
  // dotfiles are never globbed (*.stats does not match .foo.stats)
  writeFileSync(join(ctx.statsDir, '.hidden.stats'), 'a1x/liisa/d 1 1\n');
  statsDrop(ctx, 'a1x', 'liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '.hidden.stats'), 'utf8'),
    'a1x/liisa/d 1 1\n',
  );
  // missing stats dir → empty glob → no-op, no throw
  const { ctx: ctx2 } = makeCtx({}, NOW);
  rmSync(ctx2.statsDir, { recursive: true });
  statsDrop(ctx2, 'a1x', 'liisa', NOW);
});

// /run/dnsdist/doh: `last=` + per-minute `<epoch>=<count>` buckets
void test('dohDump parses last= and buckets', () => {
  const { buckets, lastTs } = dohDump(
    'last=1763128807\n1763128740=3\n1763128800=7\n',
  );
  assert.equal(lastTs, 1763128807);
  assert.deepEqual(Object.fromEntries(buckets), {
    '1763128740': 3,
    '1763128800': 7,
  });
  // last=0 reads as never; non-bucket lines are ignored
  const empty = dohDump('last=0\njunk line\n');
  assert.equal(empty.lastTs, null);
  assert.equal(empty.buckets.size, 0);
  assert.equal(dohDump('').lastTs, null);
});

// live's 2 s tick: delta = buckets' growth since the previous snapshot;
// a bucket only grows, dropped keys are forgotten (24 h rotation)
void test('dohDelta counts only new requests', () => {
  const prev = new Map([[1763128740, 3]]);
  // same minute grew +2, a new minute arrived with 5 → +7
  assert.equal(dohDelta(prev, 'last=1\n1763128740=5\n1763128800=5\n'), 7);
  // next poll with no new requests → 0
  assert.equal(dohDelta(prev, 'last=1\n1763128740=5\n1763128800=5\n'), 0);
  // rotation dropped 1763128740 — forgotten, never a negative delta
  prev.set(1763128740, 9);
  assert.equal(dohDelta(prev, '1763128800=5\n'), 0);
  assert.deepEqual([...prev.keys()], [1763128800]);
  // a same-minute decrease is a dnsdist restart (in-memory buckets):
  // the lower count is all new requests, never a miss
  prev.clear();
  prev.set(1763128800, 9);
  assert.equal(dohDelta(prev, '1763128800=2\n'), 2);
  assert.equal(dohDelta(prev, '1763128800=5\n'), 3);
});
