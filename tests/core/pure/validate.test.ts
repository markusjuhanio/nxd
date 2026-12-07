// Tests for core/pure/validate.ts — expectations pin the deleted bash
// behavior (ts-core migration → Tests).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  hostMatchesNameRule,
  isValidAccountId,
  isValidDomainName,
  isValidDownloadPath,
  isValidName,
  isValidProfileSni,
  isValidQpsLimit,
  isValidUserName,
  parseDebugMinutes,
  parseInt64,
  parseOwnDomain,
} from '../../../core/pure/validate.ts';

// valid_name: lowercase a-z and 0-9 only.
void test('isValidName', () => {
  assert.equal(isValidName('liisa'), true);
  assert.equal(isValidName('liisa1'), true);
  assert.equal(isValidName(''), false);
  assert.equal(isValidName('Liisa'), false);
  assert.equal(isValidName('liisa_matti'), false); // underscore not allowed here
  assert.equal(isValidName('a-b'), false);
});

// ^[a-z][a-z0-9]{1,15}$: letter start, 2–16 chars.
void test('isValidAccountId', () => {
  assert.equal(isValidAccountId('a3f9c1'), true);
  assert.equal(isValidAccountId('abc'), true);
  assert.equal(isValidAccountId('a1'), true);
  assert.equal(isValidAccountId('a'), false);
  assert.equal(isValidAccountId('1abc'), false);
  assert.equal(isValidAccountId('a_b'), false);
  assert.equal(isValidAccountId('abcdefghijklmnop'), true); // 16 chars
  assert.equal(isValidAccountId('abcdefghijklmnopq'), false); // 17 chars
});

// ^[a-z][a-z0-9]{0,15}$: letter start, max 16 chars.
void test('isValidUserName', () => {
  assert.equal(isValidUserName('liisa'), true);
  assert.equal(isValidUserName('l'), true);
  assert.equal(isValidUserName('abcdefghijklmnop'), true); // 16 chars
  assert.equal(isValidUserName('abcdefghijklmnopq'), false); // 17 chars
  assert.equal(isValidUserName('1liisa'), false);
  assert.equal(isValidUserName('_liisa'), false);
});

// domain labels; the TLD is a full label too — 2–63 chars, no edge
// hyphen; the whole name ≤ 253 chars.
void test('isValidDomainName', () => {
  assert.equal(isValidDomainName('example.com'), true);
  assert.equal(isValidDomainName('a.bc'), true);
  assert.equal(isValidDomainName('a-b.example.com'), true);
  assert.equal(isValidDomainName('example'), false); // no dot → TLD group missing
  assert.equal(isValidDomainName('a.b'), false); // TLD shorter than 2 chars
  assert.equal(isValidDomainName('-bad.com'), false);
  assert.equal(isValidDomainName('bad-.com'), false);
  assert.equal(isValidDomainName('a.-com'), false); // TLD edge hyphen
  assert.equal(isValidDomainName('a.c-'), false);
  assert.equal(
    isValidDomainName(`${'a'.repeat(63)}.${'b'.repeat(63)}.example.com`),
    true,
  );
  // >253 chars with every label valid — the length cap is what rejects
  assert.equal(
    isValidDomainName(
      `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.example.com`,
    ),
    false,
  );
});

// p-<16-or-32 hex>: the generated download path — 16 hex for new
// credentials, 32-hex F4-era store rows keep passing.
void test('isValidDownloadPath', () => {
  assert.equal(isValidDownloadPath('p-11111111111111111111111111111111'), true);
  assert.equal(isValidDownloadPath('p-2222222222222222'), true);
  assert.equal(isValidDownloadPath('p-222222222222222'), false); // 15 hex
  assert.equal(isValidDownloadPath('p-22222222222222222'), false); // 17 hex
  assert.equal(isValidDownloadPath('p-1111111111111111111111111111111'), false); // 31
  assert.equal(
    isValidDownloadPath('p-111111111111111111111111111111111'),
    false,
  ); // 33
  assert.equal(
    isValidDownloadPath('p-gggggggggggggggggggggggggggggggg'),
    false,
  );
  assert.equal(isValidDownloadPath('2222222222222222'), false); // no p- prefix
  assert.equal(isValidDownloadPath(''), false);
});

// <16-or-32 hex>.<domain>: the generated profile SNI — same two
// credential lengths as isValidDownloadPath.
void test('isValidProfileSni', () => {
  assert.equal(
    isValidProfileSni('11111111111111111111111111111111.example.com'),
    true,
  );
  assert.equal(isValidProfileSni('1111111111111111.example.com'), true);
  assert.equal(isValidProfileSni('111111111111111.example.com'), false); // 15
  assert.equal(isValidProfileSni('11111111111111111.example.com'), false); // 17
  assert.equal(
    isValidProfileSni('111111111111111111111111111111111.example.com'),
    false,
  ); // 33 hex
  assert.equal(
    isValidProfileSni('11111111111111111111111111111111.bad-.com'),
    false,
  ); // prefix ok, bad domain
  assert.equal(isValidProfileSni('example.com'), false); // no hex prefix
  assert.equal(isValidProfileSni(''), false);
});

// the shared exact/and-below host rule: exact matches the name only,
// below matches the name and every descendant.
void test('hostMatchesNameRule', () => {
  assert.equal(hostMatchesNameRule('example.com', 'example.com', false), true);
  assert.equal(hostMatchesNameRule('example.com', 'other.com', false), false);
  // an exact rule does not match descendants
  assert.equal(
    hostMatchesNameRule('www.example.com', 'example.com', false),
    false,
  );
  // a below rule matches the name itself and descendants at any depth
  assert.equal(hostMatchesNameRule('example.com', 'example.com', true), true);
  assert.equal(
    hostMatchesNameRule('www.example.com', 'example.com', true),
    true,
  );
  assert.equal(
    hostMatchesNameRule('a.b.example.com', 'example.com', true),
    true,
  );
  assert.equal(hostMatchesNameRule('other.com', 'example.com', true), false);
  // a suffix lookalike is not below the rule name
  assert.equal(
    hostMatchesNameRule('badexample.com', 'example.com', true),
    false,
  );
  assert.equal(
    hostMatchesNameRule('badexample.com', 'example.com', false),
    false,
  );
});

// digits only, ≤ u32 max — the value lands in a '>>> 0' cdb field.
void test('isValidQpsLimit', () => {
  assert.equal(isValidQpsLimit('0'), true);
  assert.equal(isValidQpsLimit('150'), true);
  assert.equal(isValidQpsLimit('4294967295'), true); // u32 max
  assert.equal(isValidQpsLimit('4294967296'), false); // would wrap
  assert.equal(isValidQpsLimit(''), false);
  assert.equal(isValidQpsLimit('12a'), false);
  assert.equal(isValidQpsLimit('-1'), false);
  assert.equal(isValidQpsLimit('1.5'), false);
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
