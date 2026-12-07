// Tests for core/pure/wireguard.ts — the shared `wg show` row parser.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  parseWireGuardShowRows,
  WIREGUARD_ACTIVE_SECONDS,
} from '../../../core/pure/wireguard.ts';

void test('parseWireGuardShowRows splits whitespace-separated key/value rows', () => {
  const rows = parseWireGuardShowRows('pub-a\t1700000000\npub-b  1700000100\n');
  assert.deepEqual(rows, [
    { key: 'pub-a', value: '1700000000' },
    { key: 'pub-b', value: '1700000100' },
  ]);
});

void test('parseWireGuardShowRows skips blanks and keeps one-field rows empty', () => {
  const rows = parseWireGuardShowRows('\n  \npub-a\n\tpub-b\t0\n');
  assert.deepEqual(rows, [
    { key: 'pub-a', value: '' },
    { key: 'pub-b', value: '0' },
  ]);
});

void test('WIREGUARD_ACTIVE_SECONDS is the five-minute active-handshake limit', () => {
  assert.equal(WIREGUARD_ACTIVE_SECONDS, 300);
});
