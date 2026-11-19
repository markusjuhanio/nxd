// Tests for core/store/publish.ts — the validate-then-atomic-replace
// write path. Identical files are untouched, changed files keep
// owner/mode, missing files are created 640 root:_dnsdist via installAs,
// and a validation failure writes nothing.
import assert from 'node:assert/strict';
import {
  chmodSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { StoreRows } from '../../../core/store/import.ts';

import { bin } from '../../../core/runtime/bin.ts';
import {
  openStore,
  replaceStoreRows,
  withStore,
} from '../../../core/store/db.ts';
import {
  parseAccountRows,
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from '../../../core/store/import.ts';
import { publishStoreFiles } from '../../../core/store/publish.ts';
import { FIXTURE, installHandler, makeCtx, makeRunner } from '../../helpers.ts';

const ROWS: StoreRows = {
  accounts: parseAccountRows(FIXTURE.accountsLua),
  debug: parseDebugRows(FIXTURE.debugLua),
  limits: parseLimitRows(FIXTURE.limitsSortedLua),
  profiles: parseProfileRows(FIXTURE.usersLua),
};

const ctxWithRunner = (files: Parameters<typeof makeCtx>[0]) => {
  const { ctx } = makeCtx(files);
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  return ctx;
};

const seededDb = async (ctx: ServerContext, rows: StoreRows = ROWS) => {
  const db = openStore(':memory:');
  await withStore(db, (d) => {
    replaceStoreRows(d, rows);
  });
  return db;
};

const fixtureFiles = {
  accountsLua: FIXTURE.accountsLua,
  debugLua: FIXTURE.debugLua,
  limitsLua: FIXTURE.limitsSortedLua,
  usersLua: FIXTURE.usersLua,
};

void test('identical files are reported and left untouched', async () => {
  const ctx = ctxWithRunner(fixtureFiles);
  const before = {
    debug: readFileSync(ctx.debugLua, 'utf8'),
    limits: readFileSync(ctx.limitsLua, 'utf8'),
    users: readFileSync(ctx.usersLua, 'utf8'),
  };
  const db = await seededDb(ctx);
  try {
    const out = await publishStoreFiles(ctx, db);
    assert.deepEqual(out, [
      { file: 'users.lua', status: 'identical' },
      { file: 'limits.lua', status: 'identical' },
      { file: 'debug.lua', status: 'identical' },
    ]);
  } finally {
    db.close();
  }
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before.users);
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before.limits);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), before.debug);
});

void test('changed files are rewritten keeping mode; missing files created', async () => {
  const ctx = ctxWithRunner(fixtureFiles);
  // limits.lua gets a new value in the store and a restrictive mode —
  // atomicRewrite must keep it; debug.lua is deleted → create path.
  chmodSync(ctx.limitsLua, 0o600);
  const changed: StoreRows = {
    ...ROWS,
    limits: [...ROWS.limits, { key: 'new_user', value: '42' }],
  };
  unlinkSync(ctx.debugLua);
  const db = await seededDb(ctx, changed);
  try {
    const out = await publishStoreFiles(ctx, db);
    assert.deepEqual(out, [
      { file: 'users.lua', status: 'identical' },
      { file: 'limits.lua', status: 'written' },
      { file: 'debug.lua', status: 'created' },
    ]);
  } finally {
    db.close();
  }
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('new_user = 42'));
  assert.equal(statSync(ctx.limitsLua).mode & 0o777, 0o600);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), FIXTURE.debugLua);
  assert.equal(statSync(ctx.debugLua).mode & 0o777, 0o640);
  // the installAs tmp file is always cleaned up
  assert.deepEqual(
    readdirSync(dirname(ctx.debugLua)).filter((f) => f.startsWith('.')),
    [],
  );
});

void test('a validation failure writes nothing', async () => {
  const ctx = ctxWithRunner(fixtureFiles);
  const before = {
    debug: readFileSync(ctx.debugLua, 'utf8'),
    limits: readFileSync(ctx.limitsLua, 'utf8'),
    users: readFileSync(ctx.usersLua, 'utf8'),
  };
  // bypass the parsers: a quote inside dl is not Lua-safe and must stop
  // the publish before any file is touched
  const bad: StoreRows = {
    ...ROWS,
    profiles: ROWS.profiles.map((p, i) =>
      i === 0 ? { ...p, dl: 'd"broken' } : p,
    ),
  };
  const db = await seededDb(ctx, bad);
  try {
    await assert.rejects(publishStoreFiles(ctx, db), /Lua-safe/);
  } finally {
    db.close();
  }
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before.users);
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before.limits);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), before.debug);
});
