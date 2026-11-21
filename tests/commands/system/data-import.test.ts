// Tests for commands/system/data-import.ts — dry run reports per-file
// verdicts and writes nothing; apply writes the database and the
// changed files; bad args are a usage error. Accounts come from the
// store itself since roadmap 2 b2-2 — apply never re-imports
// accounts.lua and preserves store-only rows.
import assert from 'node:assert/strict';
import {
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/data-import.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  insertAccountRow,
  loadStoreRows,
  openStore,
} from '../../../core/store/db.ts';
import { renderStoreFiles } from '../../../core/store/render.ts';
import {
  dropStore,
  errText,
  FIXTURE,
  fixtureCtx,
  installHandler,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

// canonical files: the fixture limits text is unsorted, the sorted
// variant is what the renderer produces byte-for-byte
const CANONICAL = {
  debugLua: FIXTURE.debugLua,
  limitsLua: FIXTURE.limitsSortedLua,
  usersLua: FIXTURE.usersLua,
};

void test('dry run reports identical files and writes nothing', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  dropStore(ctx); // fixtureCtx seeds the store; dry run must not touch it
  const before = readFileSync(ctx.usersLua, 'utf8');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.ok(text.includes('accounts: 0 rows (from store)\n'));
  assert.ok(text.includes('users.lua: identical\n'));
  assert.ok(text.includes('limits.lua: identical\n'));
  assert.ok(text.includes('debug.lua: identical\n'));
  assert.ok(text.includes('dry run'));
  assert.equal(errText(err), '');
  assert.equal(existsSync(ctx.dataDb), false);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before);
});

void test('dry run flags a file the renderer would change', async () => {
  // default fixture limits.lua is unsorted → the store renders sorted
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.ok(text.includes('users.lua: identical\n'));
  assert.ok(text.includes('limits.lua: different\n'));
  assert.ok(text.includes('debug.lua: identical\n'));
  assert.equal(existsSync(ctx.dataDb), false);
});

void test('apply writes the database and rewrites non-canonical files', async () => {
  // default fixture limits.lua is unsorted — parseable but not what the
  // renderer produces, so apply rewrites it sorted
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], io), 0);
  const text = outText(out);
  assert.ok(text.includes('accounts: 2 rows (from store)\n'));
  assert.ok(text.includes('users.lua: identical\n'));
  assert.ok(text.includes('limits.lua: written\n'));
  assert.ok(text.includes('debug.lua: identical\n'));
  assert.ok(text.includes(`database: ${ctx.dataDb}\n`));
  assert.equal(errText(err), '');
  assert.ok(existsSync(ctx.dataDb));
  assert.equal(statSync(ctx.dataDb).mode & 0o777, 0o600);
  const db = openStore(ctx.dataDb);
  try {
    const rows = loadStoreRows(db);
    assert.equal(rows.profiles.length, 4);
    assert.equal(rows.accounts.length, 2);
    assert.equal(rows.limits.length, 4);
    assert.equal(rows.debug.length, 1);
  } finally {
    db.close();
  }
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), FIXTURE.limitsSortedLua);
  // apply is an audited writeStore call — one data.log line post-commit
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / data-import apply\n$/);
});

void test('apply preserves accounts that only exist in the store', async () => {
  const { ctx } = fixtureCtx();
  // a store-only account no Lua file knows about (e.g. added after the
  // last accounts.lua import) must survive the row swap
  const db = openStore(ctx.dataDb);
  try {
    insertAccountRow(db, {
      contact: 'solo@example.com',
      id: 'solo1',
      maxProfiles: '5',
      maxUsers: '2',
    });
  } finally {
    db.close();
  }
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], io), 0);
  assert.ok(outText(out).includes('accounts: 3 rows (from store)\n'));
  const db2 = openStore(ctx.dataDb);
  try {
    const ids = loadStoreRows(db2).accounts.map((r) => r.id);
    assert.deepEqual(ids, ['a1x', 'b2y', 'solo1']);
  } finally {
    db2.close();
  }
});

void test('apply on canonical files reports identical and still writes the db', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], io), 0);
  const text = outText(out);
  assert.ok(text.includes('users.lua: identical\n'));
  assert.ok(text.includes('limits.lua: identical\n'));
  assert.ok(text.includes('debug.lua: identical\n'));
  assert.ok(existsSync(ctx.dataDb));
});

void test('republish regenerates the files from the store', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  // drift the file so it would no longer even parse — republish never
  // parses the .lua files, so it is the fix for this exact case
  writeFileSync(ctx.debugLua, `${readFileSync(ctx.debugLua, 'utf8')}-- x\n`);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['republish'], io), 0);
  const text = outText(out);
  assert.ok(text.includes('users.lua: identical\n'));
  assert.ok(text.includes('limits.lua: identical\n'));
  assert.ok(text.includes('debug.lua: written\n'));
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), FIXTURE.debugLua);
  // A4/C1: republish skips writeStore, so it refreshes users.cdb +
  // config.cdb itself — first bundle publish on this ctx; users.cdb
  // carries 4 profiles × 3 keys (path + sni + u/ alias), config.cdb
  // the `ip`, `dbg/a1x_liisa` and `statkeys` rows (no safesearch.lua
  // in the fixture → no `safe/` keys)
  assert.ok(text.includes('users.cdb: 12 keys\n'));
  assert.ok(text.includes('config.cdb: 3 keys\n'));
  assert.ok(text.includes('bundle: v1\n'));
  assert.equal(errText(err), '');
  // audited like a store write — one data.log line
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / data-import republish\n$/);
});

void test('republish without a store errors instead of creating an empty db', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  dropStore(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['republish'], io), 1);
  assert.ok(errText(err).includes(`data store missing: ${ctx.dataDb}`));
  // openStore never ran — no empty database left behind
  assert.equal(existsSync(ctx.dataDb), false);
});

void test('republish on an empty store refuses to wipe the files', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  dropStore(ctx);
  // a valid but empty db — what a crashed openStore leaves behind
  const db = openStore(ctx.dataDb);
  db.close();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['republish'], io), 1);
  assert.ok(errText(err).includes(`data store is empty: ${ctx.dataDb}`));
  // the populated files survived
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), FIXTURE.usersLua);
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), FIXTURE.limitsSortedLua);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), FIXTURE.debugLua);
});

void test('republish on a legitimately emptied store is a no-op', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  dropStore(ctx);
  const db = openStore(ctx.dataDb);
  const rendered = renderStoreFiles(loadStoreRows(db));
  db.close();
  // a store emptied by deletes republishes the same empty renders —
  // the files already hold them, so there is nothing to lose
  writeFileSync(ctx.usersLua, rendered.usersLua);
  writeFileSync(ctx.limitsLua, rendered.limitsLua);
  writeFileSync(ctx.debugLua, rendered.debugLua);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['republish'], io), 0);
  assert.match(
    outText(out),
    /users\.lua: identical\nlimits\.lua: identical\ndebug\.lua: identical\n/,
  );
});

void test('republish on an empty store creates missing files', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  // installAs runs for the 'created' path — mock install like publish.test
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  dropStore(ctx);
  const db = openStore(ctx.dataDb);
  db.close();
  for (const p of [ctx.debugLua, ctx.limitsLua, ctx.usersLua]) {
    rmSync(p);
  }
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['republish'], io), 0);
  assert.match(
    outText(out),
    /users\.lua: created\nlimits\.lua: created\ndebug\.lua: created\n/,
  );
});

void test('bad args and malformed files are errors', async () => {
  const { ctx } = fixtureCtx(CANONICAL);
  dropStore(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], io), 1);
  assert.equal(errText(err), 'usage: data-import [apply|republish]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply', 'x'], io2), 1);
  assert.equal(errText(err2), 'usage: data-import [apply|republish]\n');
  // a non-canonical users.lua stops the import naming the line
  writeFileSync(ctx.usersLua, 'return {\n  junk\n}\n');
  const { err: err3, io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io3), 1);
  assert.ok(errText(err3).includes('users.lua: line 2'));
  assert.equal(outText(out3), '');
  assert.equal(existsSync(ctx.dataDb), false);
});
