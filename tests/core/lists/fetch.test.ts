// Tests for core/lists/fetch.ts — the blocklist fetcher:
// fetched content replaces the list file atomically (and only when
// it changed), an http error / empty body / >50 % shrink keeps the
// last good file and sets last_error, file:// urls read only inside
// listsSrcDir, and orphan *.txt files are swept. ctx.listFetch is
// faked — no network; the store is a real temp-dir sqlite. The run's
// A4 tail rebuilds blocklist.cdb through publishBundle — install is
// handled for real so the bundle lands in the temp dir.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { ListRow } from '../../../core/store/db.ts';

import {
  countListNames,
  type ListFetch,
  listsUpdate,
} from '../../../core/lists/fetch.ts';
import { listFileName } from '../../../core/lists/sources.ts';
import {
  listListRows,
  openStore,
  replaceListRows,
  setListStatus,
} from '../../../core/store/db.ts';
import { bin, fixtureCtx, installHandler, makeRunner } from '../../helpers.ts';

const URL_A = 'https://lists.example.org/a.txt';
const URL_B = 'https://lists.example.org/b.txt';

// install for real — the A4 publish path creates the bundle dirs and
// installs the cdb/MANIFEST into the temp dir
const useRunner = (ctx: ServerContext): void => {
  ctx.runner = makeRunner({ [bin.install]: installHandler }).runner;
};

const BODY =
  '# comment\n||ads.example.com^\n||track.example.net^\n0.0.0.0 host.example.org\n';
const NAMES = 3;

// replace the lists table with the given rows (fixtureCtx seeds the
// other tables already). Since C2-1 the run syncs the store to the
// catalog first — seeding means declaring that catalog.
const seedLists = (
  ctx: ServerContext,
  rows: { category: 'ads'; url: string }[],
): void => {
  const db = openStore(ctx.dataDb);
  try {
    replaceListRows(db, rows);
  } finally {
    db.close();
  }
  ctx.listSources = new Map(rows.map((r) => [r.url, r.category]));
};

const setStatus = (
  ctx: ServerContext,
  url: string,
  st: { lastError: string; lastOk: string; nameCount: number },
): void => {
  const db = openStore(ctx.dataDb);
  try {
    setListStatus(db, url, st);
  } finally {
    db.close();
  }
};

const rowOf = (ctx: ServerContext, url: string): ListRow => {
  const db = openStore(ctx.dataDb);
  try {
    const r = listListRows(db).find((x) => x.url === url);
    assert.ok(r !== undefined, `lists row missing: ${url}`);
    return r;
  } finally {
    db.close();
  }
};

const okFetch =
  (bodies: Record<string, string | { status: number }>): ListFetch =>
  (url) => {
    if (!(url in bodies)) {
      return Promise.reject(new Error('connection refused'));
    }
    const b = bodies[url];
    if (typeof b !== 'string') {
      return Promise.resolve({
        ok: false,
        status: b.status,
        text: () => Promise.resolve(''),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(b),
    });
  };

void test('ok fetch writes the file and stamps the row', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [
    { category: 'ads', url: URL_A },
    { category: 'ads', url: URL_B },
  ]);
  ctx.listFetch = okFetch({ [URL_A]: BODY, [URL_B]: BODY });
  const { bundle, rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [
    { error: null, names: NAMES, url: URL_A },
    { error: null, names: NAMES, url: URL_B },
  ]);
  // A4: the run ends by rebuilding blocklist.cdb — both lists carry
  // the same 3 names, merged to 3 unique records
  assert.ok(bundle !== null);
  assert.equal(bundle.status, 'published');
  assert.equal(bundle.names, NAMES);
  const file = join(ctx.listsDir, listFileName(URL_A));
  assert.equal(readFileSync(file, 'utf8'), BODY);
  const row = rowOf(ctx, URL_A);
  assert.equal(row.lastError, '');
  assert.equal(row.nameCount, NAMES);
  assert.notEqual(row.lastOk, '0');
});

void test('http error keeps the old file and sets last_error', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: NAMES });
  const file = join(ctx.listsDir, listFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  ctx.listFetch = okFetch({ [URL_A]: { status: 503 } });
  const { rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [{ error: 'http 503', names: 0, url: URL_A }]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  const row = rowOf(ctx, URL_A);
  assert.equal(row.lastError, 'http 503');
  assert.equal(row.lastOk, '100'); // untouched
});

void test('a >50% shrink keeps the last good file', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: NAMES });
  const file = join(ctx.listsDir, listFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  ctx.listFetch = okFetch({ [URL_A]: '||one.example.com^\n' });
  const { rows } = await listsUpdate(ctx);
  assert.equal(rows[0]?.names, 0);
  assert.match(rows[0]?.error ?? '', /^list shrunk 3 → 1$/);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  assert.equal(rowOf(ctx, URL_A).lastError, 'list shrunk 3 → 1');
});

void test('an oversized body errors and keeps the previous file', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: NAMES });
  const file = join(ctx.listsDir, listFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  // a streamed body (res.body) is byte-counted as chunks arrive — past
  // the cap the read aborts and keeps the last good file like every
  // fetch failure
  ctx.listMaxBytes = Buffer.byteLength(BODY);
  ctx.listFetch = () =>
    Promise.resolve({
      body: new ReadableStream<Uint8Array>({
        start: (c) => {
          c.enqueue(new TextEncoder().encode(BODY));
          c.enqueue(new TextEncoder().encode('||extra.example.com^\n'));
          c.close();
        },
      }),
      ok: true,
      status: 200,
      text: () => Promise.resolve(''),
    });
  const { rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [{ error: 'list too large', names: 0, url: URL_A }]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  assert.equal(rowOf(ctx, URL_A).lastError, 'list too large');
});

void test('a res.url downgrade off https is an insecure redirect', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  const file = join(ctx.listsDir, listFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  // undici reports the final URL after redirects — a fake without url
  // skips the check, an http: one refuses the body outright
  ctx.listFetch = () =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(BODY),
      url: 'http://lists.example.org/a.txt',
    });
  const { rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [
    { error: 'insecure redirect', names: 0, url: URL_A },
  ]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  assert.equal(rowOf(ctx, URL_A).lastError, 'insecure redirect');
});

void test('an empty body fails like a fetch error', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.listFetch = okFetch({ [URL_A]: '# only comments\n! header\n' });
  const { rows } = await listsUpdate(ctx);
  assert.equal(rows[0]?.error, 'no names in list');
  assert.equal(existsSync(join(ctx.listsDir, listFileName(URL_A))), false);
});

void test('file:// reads inside listsSrcDir; outside paths refused', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(join(ctx.listsSrcDir, 'local.txt'), BODY);
  const inside = `file://${ctx.listsSrcDir}/local.txt`;
  const outside = 'file:///etc/passwd';
  const deep = `file://${ctx.listsSrcDir}/sub/x.txt`;
  seedLists(ctx, [
    { category: 'ads', url: inside },
    { category: 'ads', url: outside },
    { category: 'ads', url: deep },
  ]);
  const { rows } = await listsUpdate(ctx);
  const byUrl = new Map(rows.map((r) => [r.url, r.error]));
  assert.deepEqual(
    byUrl,
    new Map([
      [inside, null],
      [outside, 'local file unreadable'],
      [deep, 'local file unreadable'],
    ]),
  );
  assert.equal(
    readFileSync(join(ctx.listsDir, listFileName(inside)), 'utf8'),
    BODY,
  );
});

void test('an empty file:// list is ok — the repo owns it', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(join(ctx.listsSrcDir, 'empty.txt'), '! header only\n');
  const url = `file://${ctx.listsSrcDir}/empty.txt`;
  seedLists(ctx, [{ category: 'ads', url }]);
  const { rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [{ error: null, names: 0, url }]);
  const row = rowOf(ctx, url);
  assert.equal(row.lastError, '');
  assert.equal(row.nameCount, 0);
  assert.notEqual(row.lastOk, '0');
});

void test('a file:// list emptied after names is a shrink, not ok', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(join(ctx.listsSrcDir, 'emptied.txt'), '! header only\n');
  const url = `file://${ctx.listsSrcDir}/emptied.txt`;
  seedLists(ctx, [{ category: 'ads', url }]);
  setStatus(ctx, url, { lastError: '', lastOk: '100', nameCount: NAMES });
  const { rows } = await listsUpdate(ctx);
  assert.equal(rows[0]?.error, `list shrunk ${NAMES} → 0`);
});

void test('orphan *.txt files are swept', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(join(ctx.listsDir, 'deadbeefdeadbeef.txt'), 'old');
  writeFileSync(join(ctx.listsDir, 'keep.md'), 'not a list');
  ctx.listFetch = okFetch({ [URL_A]: BODY });
  await listsUpdate(ctx);
  const files = readdirSync(ctx.listsDir).sort();
  assert.deepEqual(files, [listFileName(URL_A), 'keep.md'].sort());
});

void test('unchanged content is not rewritten; status still stamps', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.listFetch = okFetch({ [URL_A]: BODY });
  await listsUpdate(ctx);
  const first = readFileSync(join(ctx.listsDir, listFileName(URL_A)), 'utf8');
  assert.equal(first, BODY);
  // second run — same body: file byte-identical, last_ok re-stamped,
  // and the A4 blocklist rebuild comes back unchanged
  const { bundle, rows } = await listsUpdate(ctx);
  assert.equal(rows[0]?.error, null);
  assert.equal(bundle?.status, 'unchanged');
  assert.equal(
    readFileSync(join(ctx.listsDir, listFileName(URL_A)), 'utf8'),
    BODY,
  );
});

void test('the store syncs to the catalog before fetching', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  // a removed url leaves the table; a kept url whose category changed
  // is updated (its status fields stay); a new url is inserted and
  // fetched in the same run (C2-1 — lists-import's apply is gone)
  seedLists(ctx, [
    { category: 'ads', url: URL_A },
    { category: 'ads', url: 'https://gone.example/x.txt' },
  ]);
  setStatus(ctx, URL_A, { lastError: 'err', lastOk: '100', nameCount: 7 });
  ctx.listSources = new Map([
    [URL_A, 'threat'], // category change — the row is kept
    [URL_B, 'ads'], // new — the sync inserts it before the fetch
  ]);
  ctx.listFetch = okFetch({ [URL_A]: { status: 503 }, [URL_B]: BODY });
  const { rows } = await listsUpdate(ctx);
  assert.deepEqual(rows, [
    { error: 'http 503', names: 0, url: URL_A },
    { error: null, names: NAMES, url: URL_B },
  ]);
  const db = openStore(ctx.dataDb);
  try {
    const urls = listListRows(db).map((r) => `${r.category}:${r.url}`);
    // gone.example vanished; URL_A kept its '100' (update, not
    // delete+insert); URL_B was fetched in this run
    assert.deepEqual(urls, [`threat:${URL_A}`, `ads:${URL_B}`]);
  } finally {
    db.close();
  }
  assert.equal(rowOf(ctx, URL_A).lastOk, '100');
  assert.notEqual(rowOf(ctx, URL_B).lastOk, '0');
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.ok(log.includes('lists-update catalog'));
});

void test('an unchanged catalog writes no sync audit', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.listFetch = okFetch({ [URL_A]: BODY });
  await listsUpdate(ctx);
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.includes('lists-update catalog'), false);
});

void test('countListNames counts adblock, hosts and bare names', () => {
  const text = [
    '! comment',
    '[Adblock Plus]',
    '',
    '||ads.example.com^',
    '@@||allow.example.com^', // exception — not counted
    '0.0.0.0 host1.example.com',
    '127.0.0.1 host2.example.com',
    'bare.example.org',
    'not a domain line at all',
    '*.wild.example.com', // wildcard — not a validDomain
  ].join('\n');
  assert.equal(countListNames(text), 4);
});
