// Tests for core/pihole/lists-import.ts — the adlist → lists
// classification: enabled adlist urls join LIST_SOURCES for their
// category and carry their Pi-hole group names for the dry-run
// review; disabled, catalog-missing and adlist-missing urls are
// counted separately. The pihole-FTL queries are faked with the
// same hex-armored wire format own-import's tests use.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIST_SOURCES } from '../../../core/lists/sources.ts';
import { readListsImport } from '../../../core/pihole/lists-import.ts';
import { bin, makeCtx, makeRunner } from '../../helpers.ts';

const PIHOL = bin.piholeFtl;
const F = '\x1f'; // the shared char(31) field separator (db.ts SEP)

const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};

// adlist row → id, address, enabled
const ad = (id: number, url: string, enabled: number): string =>
  hex(`${id}${F}${url}${F}${enabled}`);

// adlist_by_group row → adlist_id, group_id, group name
const lk = (alId: number, gid: number, name: string): string =>
  hex(`${alId}${F}${gid}${F}${name}`);

const importRunner = (list: string, links: string) => {
  return makeRunner({
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('adlist_by_group')) {
        return { stdout: links };
      }
      if (sql.includes('FROM adlist')) {
        return { stdout: list };
      }
      return { stdout: '' };
    },
  });
};

// the owner's real adlist set (2026-11-20, all enabled=1): the 15
// catalog urls, one per group 'ads'/'kids'/'Default'
const realList = [...LIST_SOURCES.keys()]
  .map((url, i) => ad(i + 1, url, 1))
  .join('\n');
const realLinks = [...LIST_SOURCES.keys()]
  .map((_url, i) =>
    lk(i + 1, (i % 3) + 1, ['Default', 'ads', 'kids'][i % 3] ?? ''),
  )
  .join('\n');

void test('catalog join: 15 rows with categories and groups', async () => {
  const { ctx } = makeCtx();
  const { runner } = importRunner(`${realList}\n`, `${realLinks}\n`);
  ctx.runner = runner;
  const r = await readListsImport(ctx);
  assert.equal(r.rows.length, 15);
  assert.equal(r.skipped.disabled, 0);
  assert.equal(r.skipped.invalid, 0);
  assert.deepEqual(r.notInCatalog, []);
  assert.deepEqual(r.notInAdlist, []);
  // every row's category comes from the catalog, groups resolved
  for (const row of r.rows) {
    assert.equal(row.category, LIST_SOURCES.get(row.url));
    assert.equal(row.groups.length, 1);
  }
  // sorted by url for a stable report
  assert.deepEqual(
    r.rows.map((x) => x.url),
    [...LIST_SOURCES.keys()].sort(),
  );
});

void test('disabled, catalog-missing and adlist-missing are counted', async () => {
  const { ctx } = makeCtx();
  const urls = [...LIST_SOURCES.keys()];
  const list = [
    ad(1, urls[0] ?? '', 0), // disabled catalog url → disabled, not not-in-adlist…
    ad(2, 'https://elsewhere.example.org/x.txt', 1), // not in catalog
    ad(3, urls[1] ?? '', 1), // one real catalog row
    hex(`4${F}junk`), // malformed wire row → invalid
    // urls[2..] absent entirely → not in adlist
  ].join('\n');
  const links = [lk(2, 1, 'Default'), lk(3, 5, 'kids')].join('\n');
  const { runner } = importRunner(`${list}\n`, `${links}\n`);
  ctx.runner = runner;
  const r = await readListsImport(ctx);
  assert.equal(r.skipped.disabled, 1);
  assert.equal(r.skipped.invalid, 1);
  assert.deepEqual(r.notInCatalog, ['https://elsewhere.example.org/x.txt']);
  // urls[0] was present (disabled) — still counts as not in adlist
  // because nothing enabled carries it; urls[2..] never appeared
  assert.equal(r.notInAdlist.length, 14);
  assert.ok(!r.notInAdlist.includes(urls[1] ?? ''));
  assert.deepEqual(r.rows, [
    {
      category: LIST_SOURCES.get(urls[1] ?? ''),
      groups: ['kids'],
      url: urls[1],
    },
  ]);
});

void test('group link without a group row resolves like own-import', async () => {
  const { ctx } = makeCtx();
  const urls = [...LIST_SOURCES.keys()];
  const list = ad(1, urls[0] ?? '', 1);
  const links = [lk(1, 0, ''), lk(1, 9, '')].join('\n');
  const { runner } = importRunner(`${list}\n`, `${links}\n`);
  ctx.runner = runner;
  const r = await readListsImport(ctx);
  assert.deepEqual(r.rows[0]?.groups, ['#9', 'Default']);
});
