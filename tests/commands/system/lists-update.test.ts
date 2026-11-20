// Tests for commands/system/lists-update.ts — the per-list ok/fail
// lines, the `lists: <ok>/<total> ok` summary and the exit codes
// (1 on any failure or an empty table).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/lists-update.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore, replaceListRows } from '../../../core/store/db.ts';
import {
  dropStore,
  errText,
  fixtureCtx,
  makeIo,
  outText,
} from '../../helpers.ts';

const URL_A = 'https://lists.example.org/a.txt';
const URL_B = 'https://lists.example.org/b.txt';
const BODY = '||ads.example.com^\n||track.example.net^\n';

const seedLists = (ctx: { dataDb: string }) => {
  const db = openStore(ctx.dataDb);
  try {
    replaceListRows(db, [
      { category: 'ads', url: URL_A },
      { category: 'ads', url: URL_B },
    ]);
  } finally {
    db.close();
  }
};

void test('all lists ok → per-list lines, summary, exit 0', async () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx);
  ctx.listFetch = (url) =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(`${url}\n${BODY}`),
    });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  // the first line of each body is not a name → 2 names each
  assert.ok(text.includes(`ok 2 ${URL_A}\n`));
  assert.ok(text.includes(`ok 2 ${URL_B}\n`));
  assert.ok(text.endsWith('lists: 2/2 ok\n'));
  assert.equal(errText(err), '');
});

void test('a failed list exits 1 and still prints its line', async () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx);
  ctx.listFetch = (url) =>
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
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  const text = outText(out);
  assert.ok(text.includes(`fail http 404 ${URL_A}\n`));
  assert.ok(text.includes(`ok 2 ${URL_B}\n`));
  assert.ok(text.endsWith('lists: 1/2 ok\n'));
});

void test('an empty lists table errors without touching the network', async () => {
  const { ctx } = fixtureCtx(); // seeded store, empty lists
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'no lists — run lists-import apply\n');
  assert.equal(outText(out), '');
});

void test('a missing store is the same empty-table error', async () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'no lists — run lists-import apply\n');
});
