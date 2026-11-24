// Tests for core/cdb/names.ts — the DNS wire-name encoding shared by
// the generator, cdb-fixture and the future dnsdist readers.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { revName, unwireName, wireName } from '../../../core/cdb/names.ts';

void test('wireName encodes length-prefixed labels + root zero', () => {
  assert.deepEqual(
    wireName('example.com'),
    Buffer.from([7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0]),
  );
  assert.deepEqual(wireName('a'), Buffer.from([1, 0x61, 0]));
});

void test('wireName lowercases; unwireName is its inverse', () => {
  for (const name of ['www.EXAMPLE.com', 'a.b.c', 'x99-test.fi']) {
    assert.equal(unwireName(wireName(name)), name.toLowerCase());
  }
});

void test('wireName rejects empty and over-63-byte labels', () => {
  assert.throws(() => wireName(''), /bad wire name/);
  assert.throws(() => wireName('a..b'), /bad wire name/);
  assert.throws(() => wireName('.a'), /bad wire name/);
  assert.throws(() => wireName('a.'), /bad wire name/);
  assert.throws(() => wireName(`${'x'.repeat(64)}.com`), /bad wire name/);
  // a non-ASCII label would write multi-byte utf8 under a char-count
  // length byte — reject instead of corrupting the key
  assert.throws(() => wireName('nä.fi'), /bad wire name/);
});

void test('unwireName throws on truncated names', () => {
  assert.throws(() => unwireName(Buffer.from([3, 0x61])), /truncated/);
  assert.throws(() => unwireName(Buffer.alloc(0)), /truncated/);
});

void test('revName puts parents before their children when sorted', () => {
  assert.equal(revName('x.ads.example.com'), 'com.example.ads.x');
  const names = ['a.com', 'x.a.com', 'b.com', 'a.b.com'];
  assert.deepEqual(
    names.map(revName).sort(),
    ['a.com', 'x.a.com', 'a.b.com', 'b.com'].map(revName).sort(),
  );
});
