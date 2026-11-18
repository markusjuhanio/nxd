// Tests for core/pure/validate.ts — every expectation cites the bash line
// that produces it (SOURCE-BOUND, ts-core migration → Tests).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  bashTestInt,
  parseDebugMinutes,
  parseEcsAddress,
  parseOwnDomain,
  validAccountId,
  validName,
  validQps,
  validRateLimitTarget,
  validUserId,
  validUserName,
} from '../../../core/pure/validate.ts';

// cbe1e2b:dns/scripts/lib/resolve-user.inc:25 — valid_name: lowercase a-z and 0-9 only.
void test('validName', () => {
  assert.equal(validName('liisa'), true);
  assert.equal(validName('liisa1'), true);
  assert.equal(validName(''), false);
  assert.equal(validName('Liisa'), false);
  assert.equal(validName('liisa_matti'), false); // underscore not allowed here
  assert.equal(validName('a-b'), false);
});

// cbe1e2b:dns/scripts/lib/resolve-user.inc:7, ee5edbc:dns/scripts/users/add-profile.sh:16 — full user id allows underscores.
void test('validUserId', () => {
  assert.equal(validUserId('a3f9c1_liisa'), true);
  assert.equal(validUserId('liisa'), true);
  assert.equal(validUserId('_x'), true); // the bash regex has no letter-start rule
  assert.equal(validUserId('A3f9c1_liisa'), false);
  assert.equal(validUserId('a3f9c1-liisa'), false);
  assert.equal(validUserId(''), false);
});

// 94dd585:dns/scripts/users/rate-limit.sh:14 — optional @ prefix, then the user-id charset.
void test('validRateLimitTarget', () => {
  assert.equal(validRateLimitTarget('a3f9c1_liisa'), true);
  assert.equal(validRateLimitTarget('@a3f9c1'), true);
  assert.equal(validRateLimitTarget('ip'), true);
  assert.equal(validRateLimitTarget('@'), false);
  assert.equal(validRateLimitTarget('@@a'), false);
  assert.equal(validRateLimitTarget('A_b'), false);
});

// ab3a165:dns/scripts/users/add-account.sh:22 — ^[a-z][a-z0-9]{1,15}$: letter start, 2–16 chars.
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

// ab3a165:dns/scripts/users/add-user.sh:13 — ^[a-z][a-z0-9]{0,15}$: letter start, max 16 chars.
void test('validUserName', () => {
  assert.equal(validUserName('liisa'), true);
  assert.equal(validUserName('l'), true);
  assert.equal(validUserName('abcdefghijklmnop'), true); // 16 chars
  assert.equal(validUserName('abcdefghijklmnopq'), false); // 17 chars
  assert.equal(validUserName('1liisa'), false);
  assert.equal(validUserName('_liisa'), false);
});

// 94dd585:dns/scripts/users/rate-limit.sh:15, ab3a165:dns/scripts/users/add-user.sh:14 — digits only.
void test('validQps', () => {
  assert.equal(validQps('0'), true);
  assert.equal(validQps('150'), true);
  assert.equal(validQps(''), false);
  assert.equal(validQps('12a'), false);
  assert.equal(validQps('-1'), false);
  assert.equal(validQps('1.5'), false);
});

// 94dd585:dns/scripts/users/rate-limit.sh:32,40,59 +
// ab3a165:dns/scripts/users/set-quota.sh:14,18-19 — bash [ ] integer
// compares are DECIMAL strtoimax(…,10): '010' is 10, '08' is 8; only a
// value past int64 makes the test error (exit 2 → false).
void test('bashTestInt', () => {
  assert.equal(bashTestInt('0'), 0n);
  assert.equal(bashTestInt('00'), 0n);
  assert.equal(bashTestInt('007'), 7n);
  assert.equal(bashTestInt('08'), 8n); // decimal, NOT invalid octal
  assert.equal(bashTestInt('09'), 9n);
  assert.equal(bashTestInt('010'), 10n); // decimal 10, not octal 8
  assert.equal(bashTestInt('150'), 150n);
  assert.equal(bashTestInt('9223372036854775807'), 9223372036854775807n);
  assert.equal(bashTestInt('9223372036854775808'), null); // int64 overflow
  assert.equal(bashTestInt('99999999999999999999'), null);
  assert.equal(bashTestInt(''), null);
  assert.equal(bashTestInt('12a'), null);
  assert.equal(bashTestInt('-1'), null);
});

// 723c29b:dns/scripts/check/debug-user.sh:19-21 — "off" or digits in 1–60.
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

// fccfb37:dns/scripts/lib/own-domains.inc:53-61 (own_parse) — lowercase, strip one trailing dot,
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
  assert.equal(parseOwnDomain('ex_ample.com'), null);
  assert.equal(parseOwnDomain('*.'), null);
  assert.equal(parseOwnDomain('*.example'), null);
});

// 72d036f:dns/scripts/users/who-ecs.sh:6-9 — strips only a trailing "/32", then requires 10.x.y.z.
void test('parseEcsAddress', () => {
  assert.equal(parseEcsAddress('10.200.1.5'), '10.200.1.5');
  assert.equal(parseEcsAddress('10.200.1.5/32'), '10.200.1.5');
  assert.equal(parseEcsAddress('10.200.1.5/24'), null); // only /32 is stripped
  assert.equal(parseEcsAddress('10.200.1.5/32/32'), null);
  assert.equal(parseEcsAddress('192.168.1.1'), null);
  assert.equal(parseEcsAddress('10.300.1.1'), null);
  assert.equal(parseEcsAddress('10.200.1.256'), null);
  assert.equal(parseEcsAddress('10.200.1'), null);
  assert.equal(parseEcsAddress('10.200.1.05'), '10.200.1.05'); // leading zeros ok
});
