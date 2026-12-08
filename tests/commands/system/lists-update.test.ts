// Tests for commands/system/lists-update.ts — the per-list ok/fail
// lines, the `lists: <ok>/<total> ok` summary and the exit codes
// (1 on any failure or an empty table).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { main } from '../../../commands/system/lists-update.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { replaceListSourceRows } from '../../../core/store/tables/lists.ts';
import {
  dropStore,
  fixtureCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const URL_A = 'https://lists.example.org/a.txt';
const URL_B = 'https://lists.example.org/b.txt';
const BODY = '||ads.example.com^\n||track.example.net^\n';

// seeding the rows means declaring the catalog too — the run syncs the
// store to ctx.dependencies.listSources before fetching (C2-1)
const seedLists = (ctx: ServerContext) => {
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: URL_A },
      { category: 'ads', url: URL_B },
    ]);
  } finally {
    db.close();
  }
  ctx.dependencies.listSources = new Map([
    [URL_A, 'ads'],
    [URL_B, 'ads'],
  ]);
};

void test('all lists ok → per-list lines, summary, exit 0', async () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx);
  ctx.dependencies.listFetch = (url) =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(`${url}\n${BODY}`),
    });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  // the first line of each body is not a name → 2 names each
  assert.ok(text.includes(`ok 2 ${URL_A}\n`));
  assert.ok(text.includes(`ok 2 ${URL_B}\n`));
  // A4: the blocklist rebuild lines follow the lists summary — the
  // status writeStore already published users.cdb as v1, the
  // blocklist lands as v2
  assert.ok(
    text.endsWith(
      'lists: 2/2 ok\n' +
        'blocklist.cdb: 2 names (2 files, 0 missing, 2 skipped)\n' +
        'bundle: v2\n',
    ),
  );
  assert.equal(stderrText(err), '');
  // D1 — the run is recorded under admin-audit/jobs/
  assert.match(
    readFileSync(join(ctx.adminAuditDir, 'jobs', 'lists-update'), 'utf8'),
    /^OK=\d+\n/m,
  );
});

void test('a failed list exits 1 and still prints its line', async () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx);
  ctx.dependencies.listFetch = (url) =>
    url === URL_A
      ? Promise.resolve({
          ok: false,
          status: 404,
          text: () => Promise.resolve(''),
        })
      : Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(BODY),
        });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  const text = stdoutText(out);
  assert.ok(text.includes(`fail http 404 ${URL_A}\n`));
  assert.ok(text.includes(`ok 2 ${URL_B}\n`));
  assert.equal(stderrText(err), '1 of 2 lists failed\n');
  // the failed list left no file — the blocklist still builds from B
  // (v2 like the all-ok run: the status writeStore published v1 first)
  assert.ok(
    text.endsWith(
      'lists: 1/2 ok\n' +
        'blocklist.cdb: 2 names (1 files, 1 missing, 0 skipped)\n' +
        'bundle: v2\n',
    ),
  );
});

void test('an empty catalog errors without touching the network', async () => {
  const { ctx } = fixtureCtx(); // seeded store, empty lists
  ctx.dependencies.listSources = new Map(); // the sync can only empty it further
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'no lists configured\n');
  assert.equal(stdoutText(out), '');
});

void test('a missing store with an empty catalog is the same error', async () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  ctx.dependencies.listSources = new Map();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'no lists configured\n');
});
