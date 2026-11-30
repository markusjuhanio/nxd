// Tests for core/pure/format.ts — the ported helpers: fmt, kfmt, pl,
// ago, printf widths.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ago,
  awkNum,
  blocklistSummary,
  cmpStr,
  countList,
  daysAgoYmd,
  fmt,
  isoLocal,
  joinOrDash,
  kfmt,
  listsRowText,
  localHm,
  localYmd,
  localYmdHms,
  numOrDash,
  padLeft,
  padRight,
  pl,
  qpsText,
  readFields,
  sortNumDesc,
  strOrDash,
  windowLabel,
} from '../../../core/pure/format.ts';

void test('fmt', () => {
  assert.equal(fmt(0), '0');
  assert.equal(fmt(999), '999');
  assert.equal(fmt(1000), '1,000');
  assert.equal(fmt(1234), '1,234');
  assert.equal(fmt(1234567), '1,234,567');
  assert.equal(fmt(1000000), '1,000,000');
  assert.equal(fmt(-1234), '-1,234');
  assert.equal(fmt('12345'), '12,345');
  // the sed port is greedy: on multi-run strings it matches bash exactly,
  // including leaving a trailing 4-digit run uncomatized
  assert.equal(fmt('abc1234def5678'), 'abc1,234def5,678');
  assert.equal(fmt('12.5'), '12.5');
  // .*[0-9] can span the dot: '1.2' + ',' + '345' — bash sed does the same
  assert.equal(fmt('1.2345'), '1.2,345');
});

void test('kfmt', () => {
  assert.equal(kfmt(0), '0');
  assert.equal(kfmt(999), '999');
  assert.equal(kfmt(1000), '1.0k');
  assert.equal(kfmt(1234), '1.2k');
  assert.equal(kfmt(1500), '1.5k');
  assert.equal(kfmt(10500), '10.5k');
  assert.equal(kfmt(999999), '1000.0k');
  assert.equal(kfmt(NaN), '0'); // awk prints 0 for non-numeric input
});

void test('pl', () => {
  assert.equal(pl(1, 'user', 'users'), 'user');
  assert.equal(pl(2, 'user', 'users'), 'users');
  assert.equal(pl(0, 'account', 'accounts'), 'accounts');
});

void test('qpsText', () => {
  assert.equal(qpsText(undefined), 'none');
  assert.equal(qpsText('100'), '100 qps');
  assert.equal(qpsText('0'), '0 qps'); // a stored 0 is a limit, not 'none'
});

void test('awkNum (awk +0 numeric coercion)', () => {
  // leading whitespace skipped, numeric prefix parsed
  assert.equal(awkNum('  42 x'), 42);
  assert.equal(awkNum('\t-3.5y'), -3.5);
  assert.equal(awkNum('.5z'), 0.5);
  assert.equal(awkNum('1e3 tail'), 1000);
  // no numeric prefix → 0 like awk
  assert.equal(awkNum('abc'), 0);
  assert.equal(awkNum(''), 0);
  assert.equal(awkNum('   '), 0);
  // '+' inside the text is not a sign position awk reads mid-token… but
  // the sign IS part of the leading token: 'x+5' has no leading number
  assert.equal(awkNum('x+5'), 0);
});

void test('ago', () => {
  assert.equal(ago(0), '0s');
  assert.equal(ago(119), '119s');
  assert.equal(ago(120), '2m');
  assert.equal(ago(3599), '59m');
  assert.equal(ago(3600), '60m'); // bash shows minutes until 7200 s
  assert.equal(ago(7199), '119m');
  assert.equal(ago(7200), '2h');
  assert.equal(ago(86399), '23h');
  assert.equal(ago(86400), '24h'); // bash shows hours until 172800 s
  assert.equal(ago(172799), '47h');
  assert.equal(ago(172800), '2d');
  assert.equal(ago(604800), '7d');
});

void test('padLeft / padRight', () => {
  assert.equal(padLeft('ab', 5), '   ab'); // printf "%5s"
  assert.equal(padLeft('abcde', 3), 'abcde'); // minimum width, no truncation
  assert.equal(padRight('ab', 5), 'ab   '); // printf "%-5s"
  assert.equal(padRight(12, 4), '12  ');
});

void test('local date helpers', () => {
  // local noon 2026-11-14 — same calendar day in every realistic TZ
  const ms = new Date(2026, 10, 14, 12, 34, 56).getTime();
  assert.equal(localYmd(ms), '2026-11-14');
  assert.equal(localHm(ms), '12:34');
  assert.equal(localYmdHms(ms), '2026-11-14 12:34:56');
  // date -d "N days ago" is relative seconds, not calendar
  // days: noon minus 86400 s is always the previous local date here
  assert.equal(daysAgoYmd(0, ms), '2026-11-14');
  assert.equal(daysAgoYmd(1, ms), '2026-11-13');
  assert.equal(daysAgoYmd(30, ms), '2026-10-15');
});

void test('cmpStr', () => {
  assert.equal(cmpStr('a', 'a'), 0);
  assert.ok(cmpStr('a', 'b') < 0);
  assert.ok(cmpStr('b', 'a') > 0);
  assert.ok(cmpStr('a2', 'a10') > 0); // byte order, not numeric
});

void test('sortNumDesc / countList (sort -rn | sort|uniq -c|sort -rn)', () => {
  const rows = [
    { line: '5 two', num: 5 },
    { line: '9 b', num: 9 },
    { line: '9 a', num: 9 },
    { line: '12 x', num: 12 },
  ];
  sortNumDesc(rows);
  // numeric desc; equal numbers fall to the whole-line compare, also
  // reversed like sort -r ('9 b' before '9 a')
  assert.deepEqual(
    rows.map((r) => r.line),
    ['12 x', '9 b', '9 a', '5 two'],
  );
  // count-desc order, same tiebreak
  assert.deepEqual(countList(['a', 'b', 'b', 'a', 'c', 'b']), [
    { n: 3, v: 'b' },
    { n: 2, v: 'a' },
    { n: 1, v: 'c' },
  ]);
  assert.deepEqual(countList(['b', 'a', 'a', 'b']), [
    { n: 2, v: 'b' },
    { n: 2, v: 'a' },
  ]);
  assert.deepEqual(countList([]), []);
});

void test('readFields (bash read -r splitting)', () => {
  assert.deepEqual(readFields('a b c d', 4), ['a', 'b', 'c', 'd']);
  // last variable keeps the rest of the line
  assert.deepEqual(readFields('a b c d e', 4), ['a', 'b', 'c', 'd e']);
  // IFS runs collapse, edges ignored
  assert.deepEqual(readFields('  a   b\tc  ', 3), ['a', 'b', 'c']);
  // fewer fields → empty strings
  assert.deepEqual(readFields('a b', 4), ['a', 'b', '', '']);
  assert.deepEqual(readFields('', 2), ['', '']);
});

void test('isoLocal (date -Is)', () => {
  // ISO local time, seconds, numeric zone offset.
  // Pin TZ so the offset assertion is exact (EET = UTC+2 in November).
  const prev = process.env.TZ;
  process.env.TZ = 'Europe/Helsinki';
  try {
    const ms = new Date(2026, 10, 14, 15, 4, 5).getTime();
    assert.equal(isoLocal(ms), '2026-11-14T15:04:05+02:00');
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
  // a reset 1h ago → 'since HH:MM'; a window at/over 24h → '24h'
  assert.equal(
    windowLabel(nowSec - 3600, nowSec),
    `since ${localHm((nowSec - 3600) * 1000)}`,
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
  // domains null → the segment drops out
  assert.equal(listsRowText(base), '5h ago · fetch 1/3 · 1 failed · 1 stale');
  assert.equal(
    listsRowText({ ...base, domains: 2 }),
    '5h ago · 0.0M domains · fetch 1/3 · 1 failed · 1 stale',
  );
});

void test('blocklistSummary', () => {
  assert.equal(
    blocklistSummary({ files: 2, missing: 1, names: 1550, skipped: 2 }),
    'blocklist.cdb: 1550 names (2 files, 1 missing, 2 skipped)',
  );
});

void test('numOrDash', () => {
  assert.equal(numOrDash(null), '-');
  assert.equal(numOrDash(null, '$'), '-');
  assert.equal(numOrDash(42), '42');
  assert.equal(numOrDash(0), '0'); // 0 is a number, not 'no data'
  assert.equal(numOrDash(5, '$'), '$5');
});

void test('strOrDash', () => {
  assert.equal(strOrDash(null), '-');
  assert.equal(strOrDash(undefined), '-');
  assert.equal(strOrDash(''), '-');
  assert.equal(strOrDash('text'), 'text');
});

void test('joinOrDash', () => {
  assert.equal(joinOrDash([], ' · '), '-');
  assert.equal(joinOrDash(['a'], ' · '), 'a');
  assert.equal(joinOrDash(['a', 'b', 'c'], ' · '), 'a · b · c');
});
