// Tests for core/dnsdist/stats.ts — the stats port.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  deleteUserStatsRows,
  isLooseStatsDayFileName,
  isStatsDayFileName,
  listStatsDayFiles,
  parseDohDump,
  readAllTimeStatsTotals,
  readTodayStatsTotals,
  sumStatsByKey,
  trimStatsAndThreatLogs,
  updateDohBucketsAndCountNewRequests,
} from '../../../core/dnsdist/stats.ts';
import { makeCtx } from '../../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('listStatsDayFiles / sumStatsByKey', () => {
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
  const files = listStatsDayFiles(ctx, 3, NOW);
  assert.deepEqual(
    files.map((f) => f.date),
    ['2026-11-14', '2026-11-13', '2026-11-12'],
  );
  const sums = sumStatsByKey(ctx, 3, NOW);
  assert.deepEqual(sums.get('a1x/liisa/default'), {
    blocked: 6,
    queries: 60,
    threats: 0,
  });
  assert.deepEqual(sums.get('b2y/anna/default'), {
    blocked: 0,
    queries: 5,
    threats: 0,
  });
  assert.deepEqual(sums.get('_all'), { blocked: 5, queries: 100, threats: 0 });
  // 4-field rows parse threats; rows with <3 or >4 fields are ignored
  const { ctx: ctx2 } = makeCtx(
    {
      stats: {
        '2026-11-14': 'k 1 2 3\nk2 4\nk3 1 2 3 4\n\n_all 7 1 2\n',
      },
    },
    NOW,
  );
  const s2 = sumStatsByKey(ctx2, 1, NOW);
  assert.deepEqual(s2.get('_all'), { blocked: 1, queries: 7, threats: 2 });
  assert.deepEqual(s2.get('k'), { blocked: 2, queries: 1, threats: 3 });
  assert.equal(s2.has('k2'), false);
  assert.equal(s2.has('k3'), false);
});

void test('sumStatsByKey leading-number parsing', () => {
  const { ctx } = makeCtx(
    { stats: { '2026-11-14': 'k 12abc 2.5 1z\nk 1e2 3\n' } },
    NOW,
  );
  const s = sumStatsByKey(ctx, 1, NOW);
  // leading numbers are parsed: "12abc" → 12, "2.5" → 2.5, "1e2" → 100, "1z" → 1
  assert.deepEqual(s.get('k'), { blocked: 5.5, queries: 112, threats: 1 });
});

void test('readTodayStatsTotals', () => {
  const { ctx } = makeCtx(
    { stats: { '2026-11-14': 'a/b/c 5 1 1\n_all 10 2 3\n' } },
    NOW,
  );
  assert.deepEqual(readTodayStatsTotals(ctx, NOW), {
    blocked: 2,
    queries: 10,
    threats: 3,
  });

  const { ctx: legacy } = makeCtx(
    { stats: { '2026-11-14': '_all 10 2\n' } },
    NOW,
  );
  assert.deepEqual(readTodayStatsTotals(legacy, NOW), {
    blocked: 2,
    queries: 10,
    threats: 0,
  });

  const { ctx: empty } = makeCtx({}, NOW);
  assert.deepEqual(readTodayStatsTotals(empty, NOW), {
    blocked: 0,
    queries: 0,
    threats: 0,
  });
});

void test('stats name matchers', () => {
  // grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.stats$'
  assert.equal(isStatsDayFileName('2026-11-14.stats'), true);
  assert.equal(isStatsDayFileName('wxyz-ab-cd.stats'), false);
  assert.equal(isStatsDayFileName('2026-11-14.stats.bak'), false);
  // the ????-??-??.stats glob: 16 chars, '-' at 4 and 7, .stats tail
  assert.equal(isLooseStatsDayFileName('2026-11-14.stats'), true);
  assert.equal(isLooseStatsDayFileName('wxyz-ab-cd.stats'), true); // '?' = any char
  assert.equal(isLooseStatsDayFileName('backup.stats'), false);
  assert.equal(isLooseStatsDayFileName('2026-11-14.stats.bak'), false);
});

void test('readAllTimeStatsTotals', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '0000-00-00': '_all 1 0\n', // glob match (old day name)
        // no trailing newline joins this row with the next file's first row
        '2026-11-13': '_all 100 5',
        '2026-11-14': 'x 1 2\n_all 7 2 4\n_all onlywords\n',
        backup: '_all 999 999\n', // 12 chars → glob does not match
        'wxyz-ab-cd': '_all 2 0\n', // glob match, not a strict day name
      },
    },
    NOW,
  );
  // merged first record '_all 100 5x 1 2' adds 100 queries, 5 blocked, 1 threat;
  // '_all 7 2 4' adds 7/2/4; '_all onlywords' adds 0/0/0
  assert.deepEqual(readAllTimeStatsTotals(ctx), {
    blocked: 7,
    queries: 110,
    threats: 5,
  });
});

void test('trimStatsAndThreatLogs', () => {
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
  trimStatsAndThreatLogs(ctx, NOW);
  const read = (ymd: string) =>
    readFileSync(join(ctx.statsDir, `${ymd}.stats`), 'utf8');
  assert.equal(read('0000-00-00'), '_all 5 1\n');
  assert.equal(read('2020-01-01'), '_all 1 1\n');
  assert.equal(read('2026-08-15'), '');
  assert.equal(read('2026-08-16'), 'x/y 1 1\n');
  assert.equal(read('2026-11-14'), 'x/y 1 1\n_all 9 9\n');
});

// deleteUserStatsRows removes acct/user/<profile> rows from past days'
// files; today's file, non-matching files and legacy acct_user/<profile>
// rows stay untouched.
void test('deleteUserStatsRows', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        // slash + legacy keys — only the slash row is deleted
        '2026-11-12': 'a1x/liisa/default 10 1\na1x_liisa/kids 2 0\n_all 5 1\n',
        '2026-11-13': 'a1x/liisa/default 20 2\nb2y/anna/default 5 0\n',
        '2026-11-14': 'a1x/liisa/default 30 3\n', // today → untouched
      },
    },
    NOW,
  );
  deleteUserStatsRows(ctx, 'a1x', 'liisa', NOW);
  const read = (ymd: string) =>
    readFileSync(join(ctx.statsDir, `${ymd}.stats`), 'utf8');
  assert.equal(read('2026-11-12'), 'a1x_liisa/kids 2 0\n_all 5 1\n');
  assert.equal(read('2026-11-13'), 'b2y/anna/default 5 0\n');
  assert.equal(read('2026-11-14'), 'a1x/liisa/default 30 3\n');
});

void test('deleteUserStatsRows edges', () => {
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
  deleteUserStatsRows(ctx, 'a1x', 'liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'utf8'),
    'x/y 1 1\n',
  );
  // dotfiles are never globbed (*.stats does not match .foo.stats)
  writeFileSync(join(ctx.statsDir, '.hidden.stats'), 'a1x/liisa/d 1 1\n');
  deleteUserStatsRows(ctx, 'a1x', 'liisa', NOW);
  assert.equal(
    readFileSync(join(ctx.statsDir, '.hidden.stats'), 'utf8'),
    'a1x/liisa/d 1 1\n',
  );
  // missing stats dir → empty glob → no-op, no throw
  const { ctx: ctx2 } = makeCtx({}, NOW);
  rmSync(ctx2.statsDir, { recursive: true });
  deleteUserStatsRows(ctx2, 'a1x', 'liisa', NOW);
});

// /run/dnsdist/doh: `last=` + per-minute `<epoch>=<count>` buckets
void test('parseDohDump parses last= and buckets', () => {
  const { buckets, lastTimestamp } = parseDohDump(
    'last=1763128807\n1763128740=3\n1763128800=7\n',
  );
  assert.equal(lastTimestamp, 1763128807);
  assert.deepEqual(Object.fromEntries(buckets), {
    '1763128740': 3,
    '1763128800': 7,
  });
  // last=0 reads as never; non-bucket lines are ignored
  const empty = parseDohDump('last=0\njunk line\n');
  assert.equal(empty.lastTimestamp, null);
  assert.equal(empty.buckets.size, 0);
  assert.equal(parseDohDump('').lastTimestamp, null);
});

// live's 2 s tick: delta = buckets' growth since the previous snapshot;
// a bucket only grows, dropped keys are forgotten (24 h rotation)
void test('updateDohBucketsAndCountNewRequests counts only new requests', () => {
  const prev = new Map([[1763128740, 3]]);
  // same minute grew +2, a new minute arrived with 5 → +7
  assert.equal(
    updateDohBucketsAndCountNewRequests(
      prev,
      'last=1\n1763128740=5\n1763128800=5\n',
    ),
    7,
  );
  // next poll with no new requests → 0
  assert.equal(
    updateDohBucketsAndCountNewRequests(
      prev,
      'last=1\n1763128740=5\n1763128800=5\n',
    ),
    0,
  );
  // rotation dropped 1763128740 — forgotten, never a negative delta
  prev.set(1763128740, 9);
  assert.equal(updateDohBucketsAndCountNewRequests(prev, '1763128800=5\n'), 0);
  assert.deepEqual([...prev.keys()], [1763128800]);
  // a same-minute decrease is a dnsdist restart (in-memory buckets):
  // the lower count is all new requests, never a miss
  prev.clear();
  prev.set(1763128800, 9);
  assert.equal(updateDohBucketsAndCountNewRequests(prev, '1763128800=2\n'), 2);
  assert.equal(updateDohBucketsAndCountNewRequests(prev, '1763128800=5\n'), 3);
});
