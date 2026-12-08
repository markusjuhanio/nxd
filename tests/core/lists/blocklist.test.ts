// Tests for core/lists/blocklist.ts — the downloaded-lists → cdb
// merge: line parsing per format, normalization, same-name mask OR,
// and the listed-ancestor "and below" propagation dnsdist's
// most-specific-match lookup relies on.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { ListCategory } from '../../../core/store/tables/lists.ts';

import { decodeDnsWireName } from '../../../core/cdb/names.ts';
import {
  CATEGORY_BIT_POSITIONS,
  decodeBlocklistValue,
} from '../../../core/cdb/records.ts';
import {
  type BlocklistStats,
  buildBlocklistEntries,
} from '../../../core/lists/blocklist.ts';
import { buildListFileName } from '../../../core/lists/sources.ts';
import { openStore } from '../../../core/store/db.ts';
import { replaceListSourceRows } from '../../../core/store/tables/lists.ts';
import { fixtureCtx } from '../../helpers.ts';

interface Seed {
  category: ListCategory;
  text: string;
  url: string;
}

// list rows + their downloaded files under ctx.listsDir
const seedLists = (ctx: ServerContext, lists: Seed[]): void => {
  mkdirSync(ctx.listsDir, { recursive: true });
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(
      db,
      lists.map((l) => ({ category: l.category, url: l.url })),
    );
  } finally {
    db.close();
  }
  for (const l of lists) {
    writeFileSync(join(ctx.listsDir, buildListFileName(l.url)), l.text);
  }
};

const entries = (ctx: ServerContext) => {
  const stats: BlocklistStats = {
    files: 0,
    missing: 0,
    names: 0,
    skipped: 0,
  };
  const db = openStore(ctx.dataDb);
  try {
    const out = [...buildBlocklistEntries(db, ctx.listsDir, stats)].map(
      (e) => ({
        name: decodeDnsWireName(e.key),
        ...decodeBlocklistValue(e.value),
      }),
    );
    return { out, stats };
  } finally {
    db.close();
  }
};

const bit = (c: string): number =>
  1 << (CATEGORY_BIT_POSITIONS.get(c as never) ?? -1);

void test('adblock ||name^ = below; hosts and bare names = exact', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text:
        '! header\n' +
        '# comment\n' +
        '||ads.example.com^\n' +
        '||wild.example.com^$third-party\n' +
        '127.0.0.1 host.example.com\n' +
        'bare.example.net\n' +
        'not a domain line!!!\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  const { out, stats } = entries(ctx);
  // records come out in reverseDomainLabels order (parents before children)
  assert.deepEqual(out, [
    { below: bit('ads'), exact: 0, name: 'ads.example.com' },
    { below: 0, exact: bit('ads'), name: 'host.example.com' },
    { below: bit('ads'), exact: 0, name: 'wild.example.com' },
    { below: 0, exact: bit('ads'), name: 'bare.example.net' },
  ]);
  assert.equal(stats.files, 1);
  assert.equal(stats.names, 4);
  assert.equal(stats.skipped, 3); // ! + # + junk
});

void test('@@ exceptions never reach the output', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text: '@@||allow.example.com^\n||keep.example.com^\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  const { out } = entries(ctx);
  assert.deepEqual(
    out.map((r) => r.name),
    ['keep.example.com'],
  );
});

void test('same name in two categories merges masks; caps normalize', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text: '||ADS.EXAMPLE.COM.^\nUPPER.EXAMPLE.COM\n',
      url: 'https://lists.example.org/ads.txt',
    },
    {
      category: 'threat',
      text: '0.0.0.0 ads.example.com\nupper.example.com\n',
      url: 'https://lists.example.org/threat.txt',
    },
  ]);
  const { out } = entries(ctx);
  assert.deepEqual(out, [
    {
      below: bit('ads'),
      exact: bit('threat'),
      name: 'ads.example.com',
    },
    {
      below: 0,
      exact: bit('ads') | bit('threat'),
      name: 'upper.example.com',
    },
  ]);
});

void test("a listed child inherits every listed ancestor's below mask", () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'threat',
      text: '||base.example.com^\n',
      url: 'https://lists.example.org/t.txt',
    },
    {
      category: 'ads',
      text:
        '||deep.base.example.com^\n' + // adblock below under a below parent
        'exact.base.example.com\n' + // bare under the same parent
        'other.example.com\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  const { out } = entries(ctx);
  const byName = new Map(out.map((r) => [r.name, r]));
  assert.deepEqual(byName.get('base.example.com'), {
    below: bit('threat'),
    exact: 0,
    name: 'base.example.com',
  });
  // below child: own ads mask + inherited threat mask
  assert.deepEqual(byName.get('deep.base.example.com'), {
    below: bit('ads') | bit('threat'),
    exact: 0,
    name: 'deep.base.example.com',
  });
  // exact child: its below still answers for the ancestors above it
  assert.deepEqual(byName.get('exact.base.example.com'), {
    below: bit('threat'),
    exact: bit('ads'),
    name: 'exact.base.example.com',
  });
  assert.deepEqual(byName.get('other.example.com'), {
    below: 0,
    exact: bit('ads'),
    name: 'other.example.com',
  });
});

void test('a missing list file counts in stats and contributes nothing', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://lists.example.org/gone.txt' },
      { category: 'ads', url: 'https://lists.example.org/here.txt' },
    ]);
  } finally {
    db.close();
  }
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(
    join(ctx.listsDir, buildListFileName('https://lists.example.org/here.txt')),
    'one.example.com\n',
  );
  const { out, stats } = entries(ctx);
  assert.equal(stats.missing, 1);
  assert.equal(stats.files, 1);
  assert.deepEqual(
    out.map((r) => r.name),
    ['one.example.com'],
  );
});

void test('an unknown category is a loud error, not a silent skip', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(db, [
      { category: 'bogus' as 'ads', url: 'https://lists.example.org/x.txt' },
    ]);
  } finally {
    db.close();
  }
  const stats: BlocklistStats = {
    files: 0,
    missing: 0,
    names: 0,
    skipped: 0,
  };
  const db2 = openStore(ctx.dataDb);
  try {
    assert.throws(
      () => [...buildBlocklistEntries(db2, ctx.listsDir, stats)],
      /unknown category bogus/,
    );
  } finally {
    db2.close();
  }
});
