// Tests for core/lists/sources.ts — the catalog shape (the owner's
// 15 adlist urls with their stated categories) and the url → file
// name rule A4's generator reads back.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  LIST_CATEGORIES,
  LIST_SOURCES,
  listFileName,
} from '../../../core/lists/sources.ts';

void test('listFileName is the first 16 sha256-hex chars + .txt', () => {
  assert.equal(
    listFileName('https://example.com/list.txt'),
    '2903a3aa42833ffa.txt',
  );
  assert.equal(
    listFileName('file:///opt/nxd/dns/lists/nxd-ads.txt'),
    '3958d9ce11faab9c.txt',
  );
  for (const url of LIST_SOURCES.keys()) {
    assert.match(listFileName(url), /^[0-9a-f]{16}\.txt$/);
  }
});

void test('LIST_SOURCES is exactly the owner 16-url set with categories', () => {
  const expected: Record<string, string> = {
    'file:///opt/nxd/dns/lists/nxd-ads.txt': 'ads',
    'file:///opt/nxd/dns/lists/nxd-kids.txt': 'adult',
    'file:///opt/nxd/dns/lists/nxd-scamwatch.txt': 'threat',
    'file:///opt/nxd/dns/lists/nxd-threat.txt': 'threat',
    'https://big.oisd.nl': 'ads',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/anti.piracy.txt':
      'piracy',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/doh-vpn-proxy-bypass.txt':
      'bypass',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/dyndns.txt':
      'dyndns',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/fake.txt':
      'threat',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/gambling.txt':
      'gambling',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/nosafesearch.txt':
      'nosafesearch',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/nsfw.txt':
      'adult',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt':
      'ads',
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.txt':
      'threat',
    'https://raw.githubusercontent.com/DNSBunker/CTI/main/adblock.txt':
      'threat',
    'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/popupads.txt':
      'ads',
  };
  assert.deepEqual(Object.fromEntries(LIST_SOURCES), expected);
  assert.equal(LIST_SOURCES.size, 16);
  // every category used is a declared category
  for (const c of LIST_SOURCES.values()) {
    assert.ok(LIST_CATEGORIES.includes(c));
  }
  // the plan's per-category counts (Test it yourself step 3)
  const counts = new Map<string, number>();
  for (const c of LIST_SOURCES.values()) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  assert.deepEqual(Object.fromEntries(counts), {
    ads: 4,
    adult: 2,
    bypass: 1,
    dyndns: 1,
    gambling: 1,
    nosafesearch: 1,
    piracy: 1,
    threat: 5,
  });
});
