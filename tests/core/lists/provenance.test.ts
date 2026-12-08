// Tests for core/lists/provenance.ts — the downloaded-file scan behind
// why's `list urls` row: exact/and-below line matching, category
// filtering, missing files and stores, deterministic URL ordering.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { ListCategory } from '../../../core/store/tables/lists.ts';

import { findListSourceHits } from '../../../core/lists/provenance.ts';
import { buildListFileName } from '../../../core/lists/sources.ts';
import { openStore } from '../../../core/store/db.ts';
import { replaceListSourceRows } from '../../../core/store/tables/lists.ts';
import { dropStore, fixtureCtx } from '../../helpers.ts';

interface Seed {
  category: ListCategory;
  text?: string; // no file written when undefined — the missing-file case
  url: string;
}

// list rows + their downloaded files under ctx.listsDir (the same
// replaceListSourceRows + buildListFileName fixture pattern as blocklist.test.ts)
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
    if (l.text !== undefined) {
      writeFileSync(join(ctx.listsDir, buildListFileName(l.url)), l.text);
    }
  }
};

void test('exact lines hit the exact name only', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text: '127.0.0.1 host.example.com\nbare.example.net\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'host.example.com', ['ads']), [
    { category: 'ads', url: 'https://lists.example.org/a.txt' },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'bare.example.net', ['ads']), [
    { category: 'ads', url: 'https://lists.example.org/a.txt' },
  ]);
  // exact lines do not match descendants
  assert.deepEqual(
    findListSourceHits(ctx, 'www.host.example.com', ['ads']),
    [],
  );
  assert.deepEqual(findListSourceHits(ctx, 'x.bare.example.net', ['ads']), []);
  // and unrelated names do not hit
  assert.deepEqual(findListSourceHits(ctx, 'other.example.com', ['ads']), []);
});

void test('||name^ lines hit the name and its descendants', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text: '||ads.example.com^\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  for (const name of [
    'ads.example.com',
    'www.ads.example.com',
    'deep.www.ads.example.com',
  ]) {
    assert.deepEqual(findListSourceHits(ctx, name, ['ads']), [
      { category: 'ads', url: 'https://lists.example.org/a.txt' },
    ]);
  }
  // a suffix lookalike is not below the listed name
  assert.deepEqual(findListSourceHits(ctx, 'badads.example.com', ['ads']), []);
});

void test('comments, exceptions and junk never hit', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text:
        '! header ads.example.com\n' +
        '# comment ads.example.com\n' +
        '@@||ads.example.com^\n' +
        'not a domain line!!!\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'ads.example.com', ['ads']), []);
  assert.deepEqual(findListSourceHits(ctx, 'www.ads.example.com', ['ads']), []);
});

void test('one hit per list row, ordered by url, across categories', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'threat',
      // the matching line is repeated — still one hit for the row
      text: 'x.example.com\nx.example.com\n',
      url: 'https://lists.example.org/z.txt',
    },
    {
      category: 'ads',
      text: '||x.example.com^\n',
      url: 'https://lists.example.org/a.txt',
    },
    {
      category: 'gambling',
      text: 'x.example.com\n',
      url: 'https://lists.example.org/m.txt',
    },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'www.x.example.com', ['ads']), [
    { category: 'ads', url: 'https://lists.example.org/a.txt' },
  ]);
  // rows come out ordered by url regardless of insert order
  assert.deepEqual(
    findListSourceHits(ctx, 'x.example.com', ['ads', 'gambling', 'threat']),
    [
      { category: 'ads', url: 'https://lists.example.org/a.txt' },
      { category: 'gambling', url: 'https://lists.example.org/m.txt' },
      { category: 'threat', url: 'https://lists.example.org/z.txt' },
    ],
  );
});

void test('rows outside the given categories are skipped', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'gambling',
      text: 'x.example.com\n',
      url: 'https://lists.example.org/g.txt',
    },
    {
      category: 'ads',
      text: 'x.example.com\n',
      url: 'https://lists.example.org/a.txt',
    },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'x.example.com', ['ads']), [
    { category: 'ads', url: 'https://lists.example.org/a.txt' },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'x.example.com', []), []);
});

void test('a missing list file is skipped, not fatal', () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      // no file written for this row
      url: 'https://lists.example.org/gone.txt',
    },
    {
      category: 'ads',
      text: 'x.example.com\n',
      url: 'https://lists.example.org/here.txt',
    },
  ]);
  assert.deepEqual(findListSourceHits(ctx, 'x.example.com', ['ads']), [
    { category: 'ads', url: 'https://lists.example.org/here.txt' },
  ]);
});

void test('a missing store returns no hits', () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  assert.deepEqual(findListSourceHits(ctx, 'x.example.com', ['ads']), []);
});
