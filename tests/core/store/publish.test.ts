// Tests for core/store/publish.ts — the validate-then-atomic-replace
// write path. Identical files are untouched, changed files keep
// owner/mode, missing files are created 640 root:_dnsdist via installAs,
// and a validation failure writes nothing.
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { StoreRows } from '../../../core/store/import.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  loadStoreRows,
  openStore,
  replaceStoreRows,
  setLimitRow,
  withStore,
} from '../../../core/store/db.ts';
import {
  parseAccountRows,
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from '../../../core/store/import.ts';
import {
  publishStoreFiles,
  renderedStoreFiles,
  storeFileDiffs,
  writeStore,
} from '../../../core/store/publish.ts';
import {
  FIXTURE,
  fixtureCtx,
  installHandler,
  makeCtx,
  makeRunner,
} from '../../helpers.ts';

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
  debugLua: FIXTURE.debugLua,
  limitsLua: FIXTURE.limitsSortedLua,
  usersLua: FIXTURE.usersLua,
};

void test('renderedStoreFiles returns the store render or null', () => {
  // missing store → null — the read never creates the database
  const { ctx: empty } = makeCtx({});
  assert.equal(renderedStoreFiles(empty), null);
  // seeded → the three texts the store would publish
  const { ctx } = fixtureCtx(fixtureFiles);
  const r = renderedStoreFiles(ctx);
  assert.ok(r !== null);
  assert.equal(r.usersLua, readFileSync(ctx.usersLua, 'utf8'));
  assert.equal(r.limitsLua, readFileSync(ctx.limitsLua, 'utf8'));
  assert.equal(r.debugLua, readFileSync(ctx.debugLua, 'utf8'));
});

void test('storeFileDiffs names the drifted files', () => {
  const { ctx } = fixtureCtx(fixtureFiles);
  const r = renderedStoreFiles(ctx);
  assert.ok(r !== null);
  assert.deepEqual(storeFileDiffs(ctx, r), []);
  // a byte change and a missing file both count — publish order
  writeFileSync(ctx.debugLua, `${readFileSync(ctx.debugLua, 'utf8')}-- x\n`);
  unlinkSync(ctx.limitsLua);
  assert.deepEqual(storeFileDiffs(ctx, r), ['limits.lua', 'debug.lua']);
});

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

void test('files scope publishes only the listed files', async () => {
  const ctx = ctxWithRunner({
    ...fixtureFiles,
    debugLua: 'drifted debug\n',
    usersLua: 'drifted users\n',
  });
  const changed: StoreRows = {
    ...ROWS,
    limits: [...ROWS.limits, { key: 'scoped_user', value: '9' }],
  };
  const db = await seededDb(ctx, changed);
  try {
    const out = await publishStoreFiles(ctx, db, { files: ['limits.lua'] });
    assert.deepEqual(out, [{ file: 'limits.lua', status: 'written' }]);
  } finally {
    db.close();
  }
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('scoped_user = 9'));
  // drifted files outside the scope stay byte-identical
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), 'drifted users\n');
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), 'drifted debug\n');
});

void test('writeStore commits, audits once, then publishes the scoped files', async () => {
  const { ctx } = fixtureCtx();
  const usersBefore = readFileSync(ctx.usersLua, 'utf8');
  const debugBefore = readFileSync(ctx.debugLua, 'utf8');
  const { published, value } = await writeStore(
    ctx,
    (db) => {
      setLimitRow(db, 'new_user', '42');
      return 'ret';
    },
    { audit: 'rate-limit new_user 42', files: ['limits.lua'] },
  );
  assert.equal(value, 'ret');
  assert.deepEqual(published, [{ file: 'limits.lua', status: 'written' }]);
  // limits.lua is the canonical render of the committed rows
  assert.equal(
    readFileSync(ctx.limitsLua, 'utf8'),
    'return {\n' +
      '  ["@a1x"] = 500,\n' +
      '  _ip = 50,\n' +
      '  a1x_liisa = 100,\n' +
      '  b2y_anna = 0,\n' +
      '  new_user = 42,\n' +
      '}\n',
  );
  // unlisted files untouched; exactly one audit line after commit
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), usersBefore);
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), debugBefore);
  // A4/C1: the commit also refreshed users.cdb + config.cdb — first
  // publish is v1 (blocklist.cdb is a lists-update member; it carries
  // over once a version holds it)
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'users.cdb')));
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'config.cdb')));
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / rate-limit new_user 42\n$/);
  // the row is committed — visible from a fresh connection
  const db = openStore(ctx.dataDb);
  try {
    const rows = loadStoreRows(db);
    assert.ok(
      rows.limits.some((l) => l.key === 'new_user' && l.value === '42'),
    );
  } finally {
    db.close();
  }
});

void test('writeStore rolls back on mutation throw — no audit, no publish', async () => {
  const { ctx } = fixtureCtx();
  const before = readFileSync(ctx.limitsLua, 'utf8');
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, 'ghost', '1');
        throw new Error('boom');
      },
      { audit: 'rate-limit ghost 1', files: ['limits.lua'] },
    ),
    /boom/,
  );
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(
      loadStoreRows(db).limits.some((l) => l.key === 'ghost'),
      false,
    );
  } finally {
    db.close();
  }
});

void test('writeStore keeps the audit line when publish fails', async () => {
  const { ctx } = fixtureCtx();
  // limits.lua missing + install denied → publishStoreFiles throws after
  // the commit and the audit append already ran
  unlinkSync(ctx.limitsLua);
  const { runner } = makeRunner({
    [bin.install]: () => ({ code: 1, stderr: 'install: denied\n' }),
  });
  ctx.runner = runner;
  await assert.rejects(
    writeStore(
      ctx,
      (db) => {
        setLimitRow(db, 'new_user', '42');
      },
      { audit: 'rate-limit new_user 42', files: ['limits.lua'] },
    ),
  );
  assert.equal(existsSync(ctx.limitsLua), false);
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / rate-limit new_user 42\n$/);
  const db = openStore(ctx.dataDb);
  try {
    assert.ok(
      loadStoreRows(db).limits.some(
        (l) => l.key === 'new_user' && l.value === '42',
      ),
    );
  } finally {
    db.close();
  }
});

void test('writeStore maps a busy store to NxdError', async () => {
  const { ctx } = fixtureCtx();
  const holder = openStore(ctx.dataDb);
  try {
    holder.exec('BEGIN IMMEDIATE');
    await assert.rejects(
      writeStore(ctx, () => 'never', { audit: 'a' }),
      (err: unknown) => {
        assert.ok(err instanceof NxdError);
        assert.match(err.message, /busy/);
        return true;
      },
    );
    holder.exec('ROLLBACK');
  } finally {
    holder.close();
  }
});
