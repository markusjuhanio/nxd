// Tests for core/lists/fetch.ts — the blocklist fetcher:
// fetched content replaces the list file atomically (and only when
// it changed), an http error / empty body / a fetched list under a
// third of its stored names keeps the last good file and sets
// last_error — file:// lists skip the shrink guard — file:// urls
// read only inside listsSrcDir (a regular file, not a link),
// redirects are followed hop by hop with every hop on https, and
// orphan *.txt files are swept. ctx.dependencies.listFetch is faked — no
// network; the store is a real temp-dir sqlite. The run's A4 tail
// rebuilds blocklist.cdb through publishBundle — install is handled
// for real so the bundle lands in the temp dir.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { ListSourceRow } from '../../../core/store/tables/lists.ts';

import {
  countListNames,
  type ListFetch,
  updateLists,
} from '../../../core/lists/fetch.ts';
import { buildListFileName } from '../../../core/lists/sources.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  listListSourceRows,
  replaceListSourceRows,
  updateListSourceStatus,
} from '../../../core/store/tables/lists.ts';
import {
  fixtureCtx,
  installHandler,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const URL_A = 'https://lists.example.org/a.txt';
const URL_B = 'https://lists.example.org/b.txt';

// install for real — the A4 publish path creates the bundle dirs and
// installs the cdb/MANIFEST into the temp dir
const useRunner = (ctx: ServerContext): void => {
  ctx.dependencies.runner = makeRunner({
    [programPaths.install]: installHandler,
  }).runner;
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
    replaceListSourceRows(db, rows);
  } finally {
    db.close();
  }
  ctx.dependencies.listSources = new Map(rows.map((r) => [r.url, r.category]));
};

const setStatus = (
  ctx: ServerContext,
  url: string,
  st: { lastError: string; lastOk: string; nameCount: number },
): void => {
  const db = openStore(ctx.dataDb);
  try {
    updateListSourceStatus(db, url, st);
  } finally {
    db.close();
  }
};

const rowOf = (ctx: ServerContext, url: string): ListSourceRow => {
  const db = openStore(ctx.dataDb);
  try {
    const r = listListSourceRows(db).find((x) => x.url === url);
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

// a redirect stub: 3xx status + headers.get('location') — the shape
// the hop walk reads; a 3xx fake without headers falls into
// `http <status>`
const redirectTo = (status: number, location: string) => ({
  headers: { get: () => location },
  ok: false,
  status,
  text: () => Promise.resolve(''),
});

void test('ok fetch writes the file and stamps the row', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [
    { category: 'ads', url: URL_A },
    { category: 'ads', url: URL_B },
  ]);
  ctx.dependencies.listFetch = okFetch({ [URL_A]: BODY, [URL_B]: BODY });
  const { bundle, rows } = await updateLists(ctx);
  assert.deepEqual(rows, [
    { error: null, names: NAMES, url: URL_A },
    { error: null, names: NAMES, url: URL_B },
  ]);
  // A4: the run ends by rebuilding blocklist.cdb — both lists carry
  // the same 3 names, merged to 3 unique records
  assert.ok(bundle !== null);
  assert.equal(bundle.status, 'published');
  assert.equal(bundle.names, NAMES);
  const file = join(ctx.listsDir, buildListFileName(URL_A));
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
  const file = join(ctx.listsDir, buildListFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  ctx.dependencies.listFetch = okFetch({ [URL_A]: { status: 503 } });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: 'http 503', names: 0, url: URL_A }]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  const row = rowOf(ctx, URL_A);
  assert.equal(row.lastError, 'http 503');
  assert.equal(row.lastOk, '100'); // untouched
});

void test('a fetched list under a third keeps the last good file', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: 30 });
  const file = join(ctx.listsDir, buildListFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  ctx.dependencies.listFetch = okFetch({ [URL_A]: '||one.example.com^\n' });
  const { rows } = await updateLists(ctx);
  assert.equal(rows[0]?.names, 0);
  assert.match(rows[0]?.error ?? '', /^list shrunk 30 → 1$/);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  assert.equal(rowOf(ctx, URL_A).lastError, 'list shrunk 30 → 1');
});

void test('a fetched list keeping a third is ok', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: 30 });
  const body = Array.from(
    { length: 10 },
    (_, i) => `||n${i}.example.com^`,
  ).join('\n');
  ctx.dependencies.listFetch = okFetch({ [URL_A]: `${body}\n` });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: null, names: 10, url: URL_A }]);
  const row = rowOf(ctx, URL_A);
  assert.equal(row.nameCount, 10);
  assert.equal(row.lastError, '');
});

void test('an oversized body errors and keeps the previous file', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  setStatus(ctx, URL_A, { lastError: '', lastOk: '100', nameCount: NAMES });
  const file = join(ctx.listsDir, buildListFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  // a streamed body (res.body) is byte-counted as chunks arrive — past
  // the cap the read aborts and keeps the last good file like every
  // fetch failure
  ctx.dependencies.listMaxBytes = Buffer.byteLength(BODY);
  ctx.dependencies.listFetch = () =>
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
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: 'list too large', names: 0, url: URL_A }]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
  assert.equal(rowOf(ctx, URL_A).lastError, 'list too large');
});

void test('a res.url downgrade off https is an insecure redirect', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  const file = join(ctx.listsDir, buildListFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  // undici reports the final URL after redirects — a fake without url
  // skips the check, an http: one refuses the body outright
  ctx.dependencies.listFetch = () =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(BODY),
      url: 'http://lists.example.org/a.txt',
    });
  const { rows } = await updateLists(ctx);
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
  ctx.dependencies.listFetch = okFetch({
    [URL_A]: '# only comments\n! header\n',
  });
  const { rows } = await updateLists(ctx);
  assert.equal(rows[0]?.error, 'no names in list');
  assert.equal(existsSync(join(ctx.listsDir, buildListFileName(URL_A))), false);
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
  const { rows } = await updateLists(ctx);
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
    readFileSync(join(ctx.listsDir, buildListFileName(inside)), 'utf8'),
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
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: null, names: 0, url }]);
  const row = rowOf(ctx, url);
  assert.equal(row.lastError, '');
  assert.equal(row.nameCount, 0);
  assert.notEqual(row.lastOk, '0');
});

void test('a file:// list emptied after names is ok', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(join(ctx.listsSrcDir, 'emptied.txt'), '! header only\n');
  const url = `file://${ctx.listsSrcDir}/emptied.txt`;
  seedLists(ctx, [{ category: 'ads', url }]);
  setStatus(ctx, url, { lastError: '', lastOk: '100', nameCount: NAMES });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: null, names: 0, url }]);
  const row = rowOf(ctx, url);
  assert.equal(row.lastError, '');
  assert.equal(row.nameCount, 0);
  assert.notEqual(row.lastOk, '0');
});

void test('a file:// list shrunk at all is ok', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(join(ctx.listsSrcDir, 'shrunk.txt'), '||one.example.com^\n');
  const url = `file://${ctx.listsSrcDir}/shrunk.txt`;
  seedLists(ctx, [{ category: 'ads', url }]);
  setStatus(ctx, url, { lastError: '', lastOk: '100', nameCount: NAMES });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: null, names: 1, url }]);
  assert.equal(rowOf(ctx, url).nameCount, 1);
});

void test('orphan *.txt files are swept', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(join(ctx.listsDir, 'deadbeefdeadbeef.txt'), 'old');
  writeFileSync(join(ctx.listsDir, 'keep.md'), 'not a list');
  ctx.dependencies.listFetch = okFetch({ [URL_A]: BODY });
  await updateLists(ctx);
  const files = readdirSync(ctx.listsDir).sort();
  assert.deepEqual(files, [buildListFileName(URL_A), 'keep.md'].sort());
});

void test('unchanged content is not rewritten; status still stamps', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.dependencies.listFetch = okFetch({ [URL_A]: BODY });
  await updateLists(ctx);
  const first = readFileSync(
    join(ctx.listsDir, buildListFileName(URL_A)),
    'utf8',
  );
  assert.equal(first, BODY);
  // second run — same body: file byte-identical, last_ok re-stamped,
  // and the A4 blocklist rebuild comes back unchanged
  const { bundle, rows } = await updateLists(ctx);
  assert.equal(rows[0]?.error, null);
  assert.equal(bundle?.status, 'unchanged');
  assert.equal(
    readFileSync(join(ctx.listsDir, buildListFileName(URL_A)), 'utf8'),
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
  ctx.dependencies.listSources = new Map([
    [URL_A, 'threat'], // category change — the row is kept
    [URL_B, 'ads'], // new — the sync inserts it before the fetch
  ]);
  ctx.dependencies.listFetch = okFetch({
    [URL_A]: { status: 503 },
    [URL_B]: BODY,
  });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [
    { error: 'http 503', names: 0, url: URL_A },
    { error: null, names: NAMES, url: URL_B },
  ]);
  const db = openStore(ctx.dataDb);
  try {
    const urls = listListSourceRows(db).map((r) => `${r.category}:${r.url}`);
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
  ctx.dependencies.listFetch = okFetch({ [URL_A]: BODY });
  await updateLists(ctx);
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
    '*.wild.example.com', // wildcard — not a valid domain name
  ].join('\n');
  assert.equal(countListNames(text), 4);
});

void test('a || line without ^ is not counted', () => {
  // parseListLine emits no rule for the same line — the count must
  // agree or a feed of them passes the health guards while producing
  // zero block rules
  assert.equal(countListNames('||noend.example.com\n||ok.example.com^\n'), 1);
});

void test('a fetched list of || lines without ^ fails as empty', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.dependencies.listFetch = okFetch({
    [URL_A]: '||one.example.com\n||two.example.net\n',
  });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: 'no names in list', names: 0, url: URL_A }]);
});

void test('a file:// symlink inside listsSrcDir is refused', async () => {
  const { ctx, dir } = fixtureCtx();
  useRunner(ctx);
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  // a real file outside the dir linked in — the textual confinement
  // passes, the lstat regular-file check must refuse
  writeFileSync(join(dir, 'outside.txt'), BODY);
  symlinkSync(join(dir, 'outside.txt'), join(ctx.listsSrcDir, 'link.txt'));
  const url = `file://${ctx.listsSrcDir}/link.txt`;
  seedLists(ctx, [{ category: 'ads', url }]);
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: 'local file unreadable', names: 0, url }]);
});

void test('an https redirect chain is followed hop by hop', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  const seen: string[] = [];
  ctx.dependencies.listFetch = (url, init) => {
    // auto-follow would walk the hops inside undici, unseen by the
    // https check — the option is load-bearing, assert it
    assert.equal(init?.redirect, 'manual');
    seen.push(url);
    if (url === URL_A) {
      return Promise.resolve(redirectTo(302, 'https://cdn.example.org/b.txt'));
    }
    // a relative Location resolves against the current https url
    if (url === 'https://cdn.example.org/b.txt') {
      return Promise.resolve(redirectTo(301, '/final.txt'));
    }
    if (url === 'https://cdn.example.org/final.txt') {
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(BODY),
      });
    }
    return Promise.reject(new Error('connection refused'));
  };
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: null, names: NAMES, url: URL_A }]);
  assert.deepEqual(seen, [
    URL_A,
    'https://cdn.example.org/b.txt',
    'https://cdn.example.org/final.txt',
  ]);
});

void test('a plaintext middle hop is refused', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  const file = join(ctx.listsDir, buildListFileName(URL_A));
  mkdirSync(ctx.listsDir, { recursive: true });
  writeFileSync(file, BODY);
  // https → http → https: the final res.url would look safe — the hop
  // walk refuses the plaintext hop itself
  ctx.dependencies.listFetch = (url) =>
    url === URL_A
      ? Promise.resolve(redirectTo(302, 'http://mid.example/x.txt'))
      : Promise.reject(new Error('connection refused'));
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [
    { error: 'insecure redirect', names: 0, url: URL_A },
  ]);
  assert.equal(readFileSync(file, 'utf8'), BODY);
});

void test('a redirect loop past the hop cap errors', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.dependencies.listFetch = () => Promise.resolve(redirectTo(301, URL_A));
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [
    { error: 'too many redirects', names: 0, url: URL_A },
  ]);
});

void test('a redirect without Location falls into http <status>', async () => {
  const { ctx } = fixtureCtx();
  useRunner(ctx);
  seedLists(ctx, [{ category: 'ads', url: URL_A }]);
  ctx.dependencies.listFetch = okFetch({ [URL_A]: { status: 301 } });
  const { rows } = await updateLists(ctx);
  assert.deepEqual(rows, [{ error: 'http 301', names: 0, url: URL_A }]);
});
