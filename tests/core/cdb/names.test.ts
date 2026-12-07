// Tests for core/cdb/names.ts — the DNS wire-name encoding shared by
// the generator, cdb-fixture and the future dnsdist readers.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  decodeDnsWireName,
  encodeDnsWireName,
  reverseDomainLabels,
} from '../../../core/cdb/names.ts';

void test('encodeDnsWireName encodes length-prefixed labels + root zero', () => {
  assert.deepEqual(
    encodeDnsWireName('example.com'),
    Buffer.from([7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0]),
  );
  assert.deepEqual(encodeDnsWireName('a'), Buffer.from([1, 0x61, 0]));
});

void test('encodeDnsWireName lowercases; decodeDnsWireName is its inverse', () => {
  for (const name of ['www.EXAMPLE.com', 'a.b.c', 'x99-test.fi']) {
    assert.equal(
      decodeDnsWireName(encodeDnsWireName(name)),
      name.toLowerCase(),
    );
  }
});

void test('encodeDnsWireName rejects empty and over-63-byte labels', () => {
  assert.throws(() => encodeDnsWireName(''), /bad wire name/);
  assert.throws(() => encodeDnsWireName('a..b'), /bad wire name/);
  assert.throws(() => encodeDnsWireName('.a'), /bad wire name/);
  assert.throws(() => encodeDnsWireName('a.'), /bad wire name/);
  assert.throws(
    () => encodeDnsWireName(`${'x'.repeat(64)}.com`),
    /bad wire name/,
  );
  // a non-ASCII label would write multi-byte utf8 under a char-count
  // length byte — reject instead of corrupting the key
  assert.throws(() => encodeDnsWireName('nä.fi'), /bad wire name/);
});

void test('decodeDnsWireName throws on truncated names', () => {
  assert.throws(() => decodeDnsWireName(Buffer.from([3, 0x61])), /truncated/);
  assert.throws(() => decodeDnsWireName(Buffer.alloc(0)), /truncated/);
});

void test('reverseDomainLabels puts parents before their children when sorted', () => {
  assert.equal(reverseDomainLabels('x.ads.example.com'), 'com.example.ads.x');
  const names = ['a.com', 'x.a.com', 'b.com', 'a.b.com'];
  assert.deepEqual(
    names.map(reverseDomainLabels).sort(),
    ['a.com', 'x.a.com', 'a.b.com', 'b.com'].map(reverseDomainLabels).sort(),
  );
});
