// Tests for core/pure/format.ts output formatting and parsing helpers.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  blocklistSummary,
  compareStrings,
  countAndSortValues,
  formatAge,
  formatBundleStatus,
  formatDateDaysAgo,
  formatLocalDate,
  formatLocalDateTime,
  formatLocalIsoDateTime,
  formatLocalTime,
  formatQpsLimit,
  formatShortNumber,
  formatThousands,
  joinOrDash,
  listsRowText,
  numberOrDash,
  padLeft,
  padRight,
  parseLeadingNumber,
  pluralForm,
  sortByNumberDescending,
  splitFields,
  splitOutputLines,
  stringOrDash,
  windowLabel,
} from '../../../core/pure/format.ts';

void test('formatThousands', () => {
  assert.equal(formatThousands(0), '0');
  assert.equal(formatThousands(999), '999');
  assert.equal(formatThousands(1000), '1,000');
  assert.equal(formatThousands(1234), '1,234');
  assert.equal(formatThousands(1234567), '1,234,567');
  assert.equal(formatThousands(1000000), '1,000,000');
  assert.equal(formatThousands(-1234), '-1,234');
  assert.equal(formatThousands('12345'), '12,345');
  // digit runs inside mixed text are grouped too
  assert.equal(formatThousands('abc1234def5678'), 'abc1,234def5,678');
  assert.equal(formatThousands('12.5'), '12.5');
  // the grouping rule does not treat a decimal point specially
  assert.equal(formatThousands('1.2345'), '1.2,345');
});

void test('formatShortNumber', () => {
  assert.equal(formatShortNumber(0), '0');
  assert.equal(formatShortNumber(999), '999');
  assert.equal(formatShortNumber(1000), '1.0k');
  assert.equal(formatShortNumber(1234), '1.2k');
  assert.equal(formatShortNumber(1500), '1.5k');
  assert.equal(formatShortNumber(10500), '10.5k');
  assert.equal(formatShortNumber(999999), '1000.0k');
  assert.equal(formatShortNumber(NaN), '0'); // non-finite input becomes 0
});

void test('pluralForm', () => {
  assert.equal(pluralForm(1, 'user', 'users'), 'user');
  assert.equal(pluralForm(2, 'user', 'users'), 'users');
  assert.equal(pluralForm(0, 'account', 'accounts'), 'accounts');
});

void test('formatQpsLimit', () => {
  assert.equal(formatQpsLimit(undefined), 'none');
  assert.equal(formatQpsLimit('100'), '100 qps');
  assert.equal(formatQpsLimit('0'), '0 qps'); // a stored 0 is a limit, not 'none'
});

void test('parseLeadingNumber', () => {
  // leading whitespace is skipped and the number prefix is parsed
  assert.equal(parseLeadingNumber('  42 x'), 42);
  assert.equal(parseLeadingNumber('\t-3.5y'), -3.5);
  assert.equal(parseLeadingNumber('.5z'), 0.5);
  assert.equal(parseLeadingNumber('1e3 tail'), 1000);
  // text without a leading number becomes 0
  assert.equal(parseLeadingNumber('abc'), 0);
  assert.equal(parseLeadingNumber(''), 0);
  assert.equal(parseLeadingNumber('   '), 0);
  // text before the number means there is no leading number
  assert.equal(parseLeadingNumber('x+5'), 0);
});

void test('formatAge', () => {
  assert.equal(formatAge(0), '0s');
  assert.equal(formatAge(119), '1m');
  assert.equal(formatAge(120), '2m');
  assert.equal(formatAge(3599), '59m');
  assert.equal(formatAge(3600), '1h');
  assert.equal(formatAge(7199), '1h');
  assert.equal(formatAge(7200), '2h');
  assert.equal(formatAge(86399), '23h');
  assert.equal(formatAge(86400), '1d');
  assert.equal(formatAge(172799), '1d');
  assert.equal(formatAge(172800), '2d');
  assert.equal(formatAge(604800), '7d');
});

void test('padLeft / padRight', () => {
  assert.equal(padLeft('ab', 5), '   ab');
  assert.equal(padLeft('abcde', 3), 'abcde'); // minimum width, no truncation
  assert.equal(padRight('ab', 5), 'ab   ');
  assert.equal(padRight(12, 4), '12  ');
});

void test('local date helpers', () => {
  // local noon 2026-11-14 — the same calendar day in every realistic time zone
  const ms = new Date(2026, 10, 14, 12, 34, 56).getTime();
  assert.equal(formatLocalDate(ms), '2026-11-14');
  assert.equal(formatLocalTime(ms), '12:34');
  assert.equal(formatLocalDateTime(ms), '2026-11-14 12:34:56');
  // a day shift is a 24-hour shift, not a calendar operation
  assert.equal(formatDateDaysAgo(0, ms), '2026-11-14');
  assert.equal(formatDateDaysAgo(1, ms), '2026-11-13');
  assert.equal(formatDateDaysAgo(30, ms), '2026-10-15');
});

void test('compareStrings', () => {
  assert.equal(compareStrings('a', 'a'), 0);
  assert.ok(compareStrings('a', 'b') < 0);
  assert.ok(compareStrings('b', 'a') > 0);
  assert.ok(compareStrings('a2', 'a10') > 0); // character order, not numeric order
});

void test('sortByNumberDescending / countAndSortValues', () => {
  const rows = [
    { line: '5 two', num: 5 },
    { line: '9 b', num: 9 },
    { line: '9 a', num: 9 },
    { line: '12 x', num: 12 },
  ];
  sortByNumberDescending(rows);
  // largest number first; equal numbers use reverse whole-line order
  assert.deepEqual(
    rows.map((r) => r.line),
    ['12 x', '9 b', '9 a', '5 two'],
  );
  // highest count first, with the same tie order
  assert.deepEqual(countAndSortValues(['a', 'b', 'b', 'a', 'c', 'b']), [
    { count: 3, value: 'b' },
    { count: 2, value: 'a' },
    { count: 1, value: 'c' },
  ]);
  assert.deepEqual(countAndSortValues(['b', 'a', 'a', 'b']), [
    { count: 2, value: 'b' },
    { count: 2, value: 'a' },
  ]);
  assert.deepEqual(countAndSortValues([]), []);
});

void test('splitOutputLines', () => {
  assert.deepEqual(splitOutputLines('a\nb\n'), ['a', 'b']);
  // one trailing newline ends the last line; it adds no empty line
  assert.deepEqual(splitOutputLines('a\nb'), ['a', 'b']);
  // inner empty lines are kept
  assert.deepEqual(splitOutputLines('a\n\nb\n'), ['a', '', 'b']);
  assert.deepEqual(splitOutputLines(''), []);
});

void test('splitFields', () => {
  assert.deepEqual(splitFields('a b c d', 4), ['a', 'b', 'c', 'd']);
  // the last field keeps the rest of the line
  assert.deepEqual(splitFields('a b c d e', 4), ['a', 'b', 'c', 'd e']);
  // whitespace runs collapse and edge whitespace is ignored
  assert.deepEqual(splitFields('  a   b\tc  ', 3), ['a', 'b', 'c']);
  // missing fields become empty strings
  assert.deepEqual(splitFields('a b', 4), ['a', 'b', '', '']);
  assert.deepEqual(splitFields('', 2), ['', '']);
});

void test('formatLocalIsoDateTime', () => {
  // ISO local time with seconds and a numeric zone offset.
  // Set the time zone so the offset assertion is exact (EET is UTC+2 in November).
  const prev = process.env.TZ;
  process.env.TZ = 'Europe/Helsinki';
  try {
    const ms = new Date(2026, 10, 14, 15, 4, 5).getTime();
    assert.equal(formatLocalIsoDateTime(ms), '2026-11-14T15:04:05+02:00');
  } finally {
    if (prev === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = prev;
    }
  }
});

void test('windowLabel', () => {
  const nowSec = Math.floor(new Date(2026, 10, 14, 12, 0, 0).getTime() / 1000);
  // a reset one hour ago prints 'since HH:MM'; a 24-hour window prints '24h'
  assert.equal(
    windowLabel(nowSec - 3600, nowSec),
    `since ${formatLocalTime((nowSec - 3600) * 1000)}`,
  );
  assert.equal(windowLabel(nowSec - 86400, nowSec), '24h');
});

void test('listsRowText', () => {
  assert.equal(listsRowText(null), 'unknown');
  const base = {
    ageSec: 5 * 3600,
    domains: null,
    failed: 1,
    ok: 1,
    stale: 1,
    total: 3,
  };
  // a missing domain count leaves out that part of the row
  assert.equal(listsRowText(base), '5h ago · fetch 1/3 · 1 failed · 1 stale');
  assert.equal(
    listsRowText({ ...base, domains: 2 }),
    '5h ago · 0.0M domains · fetch 1/3 · 1 failed · 1 stale',
  );
});

void test('formatBundleStatus', () => {
  assert.equal(formatBundleStatus('unchanged', 4), 'unchanged');
  assert.equal(formatBundleStatus('published', 4), 'v4');
});

void test('blocklistSummary', () => {
  assert.equal(
    blocklistSummary({ files: 2, missing: 1, names: 1550, skipped: 2 }),
    'blocklist.cdb: 1550 names (2 files, 1 missing, 2 skipped)',
  );
});

void test('numberOrDash', () => {
  assert.equal(numberOrDash(null), '-');
  assert.equal(numberOrDash(null, '$'), '-');
  assert.equal(numberOrDash(42), '42');
  assert.equal(numberOrDash(0), '0'); // zero is a number, not missing data
  assert.equal(numberOrDash(5, '$'), '$5');
});

void test('stringOrDash', () => {
  assert.equal(stringOrDash(null), '-');
  assert.equal(stringOrDash(undefined), '-');
  assert.equal(stringOrDash(''), '-');
  assert.equal(stringOrDash('text'), 'text');
});

void test('joinOrDash', () => {
  assert.equal(joinOrDash([], ' · '), '-');
  assert.equal(joinOrDash(['a'], ' · '), 'a');
  assert.equal(joinOrDash(['a', 'b', 'c'], ' · '), 'a · b · c');
});
