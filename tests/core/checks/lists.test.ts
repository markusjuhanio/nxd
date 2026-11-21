// Tests for core/checks/lists.ts — the Lists row status and text:
// failed = last_error set, stale = last_ok missing ('0') or older
// than 12 h; a missing store is null ('unknown'), an empty table is
// zero-bad but still reported. ageSec tracks the oldest fetch,
// domains sums name_count.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { listsRowText, listsStatus } from '../../../core/checks/lists.ts';
import {
  openStore,
  replaceListRows,
  setListStatus,
} from '../../../core/store/db.ts';
import { dropStore, fixtureCtx } from '../../helpers.ts';

const NOW = Math.floor(new Date(2026, 10, 20, 12, 0, 0).getTime() / 1000);

const seed = (
  ctx: ServerContext,
  rows: {
    lastError?: string;
    lastOk?: string;
    nameCount?: number;
    url: string;
  }[],
): void => {
  const db = openStore(ctx.dataDb);
  try {
    replaceListRows(
      db,
      rows.map((r) => ({ category: 'ads', url: r.url })),
    );
    for (const r of rows) {
      setListStatus(db, r.url, {
        lastError: r.lastError ?? '',
        lastOk: r.lastOk ?? String(NOW),
        nameCount: r.nameCount ?? 100,
      });
    }
  } finally {
    db.close();
  }
};

void test('missing store → null (no suffix)', () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  assert.equal(listsStatus(ctx, NOW), null);
});

void test('empty table → total 0, nothing bad', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(listsStatus(ctx, NOW), {
    ageSec: null,
    bad: 0,
    domains: 0,
    failed: 0,
    ok: 0,
    stale: 0,
    total: 0,
  });
});

void test('fresh ok rows → all ok; ageSec is the oldest fetch', () => {
  const { ctx } = fixtureCtx();
  seed(ctx, [
    { lastOk: String(NOW - 3600), url: 'https://a.example/x' },
    { lastOk: String(NOW), url: 'https://b.example/x' },
  ]);
  assert.deepEqual(listsStatus(ctx, NOW), {
    ageSec: 3600,
    bad: 0,
    domains: 200,
    failed: 0,
    ok: 2,
    stale: 0,
    total: 2,
  });
});

void test('failed and stale mixes classify per row', () => {
  const { ctx } = fixtureCtx();
  seed(ctx, [
    { url: 'https://ok.example/x' },
    { lastError: 'http 503', url: 'https://err.example/x' }, // failed (fresh last_ok)
    { lastOk: '0', url: 'https://never.example/x' }, // stale — never fetched
    { lastOk: String(NOW - 13 * 3600), url: 'https://old.example/x' }, // stale >12 h
    // both: failed AND stale — counts in each, one bad row
    {
      lastError: 'boom',
      lastOk: String(NOW - 20 * 3600),
      url: 'https://both.example/x',
    },
  ]);
  assert.deepEqual(listsStatus(ctx, NOW), {
    ageSec: 20 * 3600, // the 'both' row's last_ok is the oldest fetch
    bad: 4,
    domains: 500,
    failed: 2,
    ok: 1,
    stale: 3,
    total: 5,
  });
});

void test('a non-numeric last_ok reads as stale and never sets the age', () => {
  const { ctx } = fixtureCtx();
  seed(ctx, [{ lastOk: 'never', url: 'https://a.example/x' }]);
  const s = listsStatus(ctx, NOW);
  assert.ok(s !== null);
  assert.equal(s.stale, 1);
  assert.equal(s.ageSec, null);
});

void test('name_count sums into domains; last_ok 0 rows are skipped', () => {
  const { ctx } = fixtureCtx();
  seed(ctx, [
    { lastOk: '0', nameCount: 50, url: 'https://a.example/x' },
    { nameCount: 1500, url: 'https://b.example/x' },
  ]);
  const s = listsStatus(ctx, NOW);
  assert.ok(s !== null);
  assert.equal(s.domains, 1550);
  assert.equal(s.ageSec, 0); // only b fetched — NOW - NOW
});

void test('listsRowText renders the row value', () => {
  const { ctx } = fixtureCtx();
  assert.equal(listsRowText(null), 'unknown');
  seed(ctx, [
    {
      lastOk: String(NOW - 5 * 3600),
      nameCount: 3700000,
      url: 'https://a.example/x',
    },
    { lastError: 'http 503', nameCount: 100, url: 'https://b.example/x' },
    { lastOk: '0', nameCount: 200, url: 'https://c.example/x' },
  ]);
  const s = listsStatus(ctx, NOW);
  assert.ok(s !== null);
  assert.equal(
    listsRowText(s),
    '5h ago · 3.7M domains · fetch 1/3 · 1 failed · 1 stale',
  );
});
