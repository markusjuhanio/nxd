// Tests for core/pure/validate.ts — expectations pin the deleted bash
// behavior (ts-core migration → Tests).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  nameRuleMatches,
  parseDebugMinutes,
  parseInt64,
  parseOwnDomain,
  validAccountId,
  validDlPath,
  validDomain,
  validName,
  validProfileSni,
  validQps,
  validRateLimitTarget,
  validUserId,
  validUserName,
} from '../../../core/pure/validate.ts';

// valid_name: lowercase a-z and 0-9 only.
void test('validName', () => {
  assert.equal(validName('liisa'), true);
  assert.equal(validName('liisa1'), true);
  assert.equal(validName(''), false);
  assert.equal(validName('Liisa'), false);
  assert.equal(validName('liisa_matti'), false); // underscore not allowed here
  assert.equal(validName('a-b'), false);
});

// full user id allows underscores.
void test('validUserId', () => {
  assert.equal(validUserId('a3f9c1_liisa'), true);
  assert.equal(validUserId('liisa'), true);
  assert.equal(validUserId('_x'), true); // the bash regex has no letter-start rule
  assert.equal(validUserId('A3f9c1_liisa'), false);
  assert.equal(validUserId('a3f9c1-liisa'), false);
  assert.equal(validUserId(''), false);
});

// optional @ prefix, then the user-id charset.
void test('validRateLimitTarget', () => {
  assert.equal(validRateLimitTarget('a3f9c1_liisa'), true);
  assert.equal(validRateLimitTarget('@a3f9c1'), true);
  assert.equal(validRateLimitTarget('ip'), true);
  assert.equal(validRateLimitTarget('@'), false);
  assert.equal(validRateLimitTarget('@@a'), false);
  assert.equal(validRateLimitTarget('A_b'), false);
});

// ^[a-z][a-z0-9]{1,15}$: letter start, 2–16 chars.
void test('validAccountId', () => {
  assert.equal(validAccountId('a3f9c1'), true);
  assert.equal(validAccountId('abc'), true);
  assert.equal(validAccountId('a1'), true);
  assert.equal(validAccountId('a'), false);
  assert.equal(validAccountId('1abc'), false);
  assert.equal(validAccountId('a_b'), false);
  assert.equal(validAccountId('abcdefghijklmnop'), true); // 16 chars
  assert.equal(validAccountId('abcdefghijklmnopq'), false); // 17 chars
});

// ^[a-z][a-z0-9]{0,15}$: letter start, max 16 chars.
void test('validUserName', () => {
  assert.equal(validUserName('liisa'), true);
  assert.equal(validUserName('l'), true);
  assert.equal(validUserName('abcdefghijklmnop'), true); // 16 chars
  assert.equal(validUserName('abcdefghijklmnopq'), false); // 17 chars
  assert.equal(validUserName('1liisa'), false);
  assert.equal(validUserName('_liisa'), false);
});

// domain labels; the TLD is a full label too — 2–63 chars, no edge
// hyphen; the whole name ≤ 253 chars.
void test('validDomain', () => {
  assert.equal(validDomain('example.com'), true);
  assert.equal(validDomain('a.bc'), true);
  assert.equal(validDomain('a-b.example.com'), true);
  assert.equal(validDomain('example'), false); // no dot → TLD group missing
  assert.equal(validDomain('a.b'), false); // TLD shorter than 2 chars
  assert.equal(validDomain('-bad.com'), false);
  assert.equal(validDomain('bad-.com'), false);
  assert.equal(validDomain('a.-com'), false); // TLD edge hyphen
  assert.equal(validDomain('a.c-'), false);
  assert.equal(
    validDomain(`${'a'.repeat(63)}.${'b'.repeat(63)}.example.com`),
    true,
  );
  // >253 chars with every label valid — the length cap is what rejects
  assert.equal(
    validDomain(
      `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.example.com`,
    ),
    false,
  );
});

// p-<16-or-32 hex>: the generated download path — 16 hex for new
// credentials, 32-hex F4-era store rows keep passing.
void test('validDlPath', () => {
  assert.equal(validDlPath('p-11111111111111111111111111111111'), true);
  assert.equal(validDlPath('p-2222222222222222'), true);
  assert.equal(validDlPath('p-222222222222222'), false); // 15 hex
  assert.equal(validDlPath('p-22222222222222222'), false); // 17 hex
  assert.equal(validDlPath('p-1111111111111111111111111111111'), false); // 31
  assert.equal(validDlPath('p-111111111111111111111111111111111'), false); // 33
  assert.equal(validDlPath('p-gggggggggggggggggggggggggggggggg'), false);
  assert.equal(validDlPath('2222222222222222'), false); // no p- prefix
  assert.equal(validDlPath(''), false);
});

// <16-or-32 hex>.<domain>: the generated profile SNI — same two
// credential lengths as validDlPath.
void test('validProfileSni', () => {
  assert.equal(
    validProfileSni('11111111111111111111111111111111.example.com'),
    true,
  );
  assert.equal(validProfileSni('1111111111111111.example.com'), true);
  assert.equal(validProfileSni('111111111111111.example.com'), false); // 15
  assert.equal(validProfileSni('11111111111111111.example.com'), false); // 17
  assert.equal(
    validProfileSni('111111111111111111111111111111111.example.com'),
    false,
  ); // 33 hex
  assert.equal(
    validProfileSni('11111111111111111111111111111111.bad-.com'),
    false,
  ); // prefix ok, bad domain
  assert.equal(validProfileSni('example.com'), false); // no hex prefix
  assert.equal(validProfileSni(''), false);
});

// the shared exact/and-below host rule: exact matches the name only,
// below matches the name and every descendant.
void test('nameRuleMatches', () => {
  assert.equal(nameRuleMatches('example.com', 'example.com', false), true);
  assert.equal(nameRuleMatches('example.com', 'other.com', false), false);
  // an exact rule does not match descendants
  assert.equal(nameRuleMatches('www.example.com', 'example.com', false), false);
  // a below rule matches the name itself and descendants at any depth
  assert.equal(nameRuleMatches('example.com', 'example.com', true), true);
  assert.equal(nameRuleMatches('www.example.com', 'example.com', true), true);
  assert.equal(nameRuleMatches('a.b.example.com', 'example.com', true), true);
  assert.equal(nameRuleMatches('other.com', 'example.com', true), false);
  // a suffix lookalike is not below the rule name
  assert.equal(nameRuleMatches('badexample.com', 'example.com', true), false);
  assert.equal(nameRuleMatches('badexample.com', 'example.com', false), false);
});

// digits only, ≤ u32 max — the value lands in a '>>> 0' cdb field.
void test('validQps', () => {
  assert.equal(validQps('0'), true);
  assert.equal(validQps('150'), true);
  assert.equal(validQps('4294967295'), true); // u32 max
  assert.equal(validQps('4294967296'), false); // would wrap
  assert.equal(validQps(''), false);
  assert.equal(validQps('12a'), false);
  assert.equal(validQps('-1'), false);
  assert.equal(validQps('1.5'), false);
});

// bash [ ] integer
// compares are DECIMAL strtoimax(…,10): '010' is 10, '08' is 8; only a
// value past int64 makes the test error (exit 2 → false).
void test('parseInt64', () => {
  assert.equal(parseInt64('0'), 0n);
  assert.equal(parseInt64('00'), 0n);
  assert.equal(parseInt64('007'), 7n);
  assert.equal(parseInt64('08'), 8n); // decimal, NOT invalid octal
  assert.equal(parseInt64('09'), 9n);
  assert.equal(parseInt64('010'), 10n); // decimal 10, not octal 8
  assert.equal(parseInt64('150'), 150n);
  assert.equal(parseInt64('9223372036854775807'), 9223372036854775807n);
  assert.equal(parseInt64('9223372036854775808'), null); // int64 overflow
  assert.equal(parseInt64('99999999999999999999'), null);
  assert.equal(parseInt64(''), null);
  assert.equal(parseInt64('12a'), null);
  assert.equal(parseInt64('-1'), null);
});

// "off" or digits in 1–60.
// Decimal now: the bash $(( ARG * 60 )) octal quirk is dropped (decision
// 2026-11-17 Q3) — '010' is 10 minutes, '08'/'09' are valid.
void test('parseDebugMinutes', () => {
  assert.equal(parseDebugMinutes('off'), 'off');
  assert.equal(parseDebugMinutes('15'), 15);
  assert.equal(parseDebugMinutes('1'), 1);
  assert.equal(parseDebugMinutes('60'), 60);
  assert.equal(parseDebugMinutes('61'), null);
  assert.equal(parseDebugMinutes('0'), null);
  assert.equal(parseDebugMinutes('007'), 7); // digits pass, numeric range applies
  assert.equal(parseDebugMinutes('010'), 10); // decimal — bash gave 8 (octal)
  assert.equal(parseDebugMinutes('060'), 60); // decimal — bash gave 48
  assert.equal(parseDebugMinutes('08'), 8); // bash rejected these as octal
  assert.equal(parseDebugMinutes('09'), 9);
  assert.equal(parseDebugMinutes('064'), null); // 64 decimal > 60
  assert.equal(parseDebugMinutes('061'), null);
  assert.equal(parseDebugMinutes('abc'), null);
  assert.equal(parseDebugMinutes(''), null);
});

// (own_parse) — lowercase, strip one trailing dot
// "*." prefix → regex kind with the escaped gravity.db pattern.
void test('parseOwnDomain', () => {
  assert.deepEqual(parseOwnDomain('example.com'), {
    kind: 'exact',
    name: 'example.com',
    pattern: 'example.com',
  });
  assert.deepEqual(parseOwnDomain('*.example.com'), {
    kind: 'regex',
    name: 'example.com',
    pattern: '(\\.|^)example\\.com$',
  });
  assert.deepEqual(parseOwnDomain('EXAMPLE.com.'), {
    kind: 'exact',
    name: 'example.com',
    pattern: 'example.com',
  });
  assert.deepEqual(parseOwnDomain('*.Example.COM.'), {
    kind: 'regex',
    name: 'example.com',
    pattern: '(\\.|^)example\\.com$',
  });
  assert.equal(parseOwnDomain('example'), null); // no dot → TLD group missing
  assert.equal(parseOwnDomain('a.b'), null); // TLD shorter than 2 chars
  assert.equal(parseOwnDomain('-bad.com'), null);
  assert.equal(parseOwnDomain('bad-.com'), null);
  assert.equal(parseOwnDomain('a.-com'), null); // TLD edge hyphen
  assert.equal(parseOwnDomain('a.c-'), null);
  // >253 chars with every label valid — the length cap is what rejects
  assert.equal(
    parseOwnDomain(
      `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.example.com`,
    ),
    null,
  );
  assert.equal(parseOwnDomain('ex_ample.com'), null);
  assert.equal(parseOwnDomain('*.'), null);
  assert.equal(parseOwnDomain('*.example'), null);
});
