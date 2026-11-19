// Tests for core/accounts/lifecycle.ts — the typed account write side
// on the SQLite store (core/commands split step 4; roadmap 2 b2-2).
// File-content asserts became store-row asserts; exact
// stdout/stderr/exit pinning lives in tests/commands/users/<cmd>.test.ts.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  addAccount,
  deleteAccount,
  setAccountQuota,
} from '../../../core/accounts/lifecycle.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { loadStoreRows, openStore } from '../../../core/store/db.ts';
import {
  parseAccountRows,
  type StoreRows,
} from '../../../core/store/import.ts';
import {
  ACCTS_C3Z,
  bin,
  delAcctRunner,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  fixtureRows,
  makeCtx,
  makeRunner,
  seedStore,
} from '../../helpers.ts';

const nxd = (kind: string, message: string) => {
  return (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, kind);
    assert.equal(err.message, message);
    return true;
  };
};

const storeRows = (ctx: ServerContext): StoreRows => {
  const db = openStore(ctx.dataDb);
  try {
    return loadStoreRows(db);
  } finally {
    db.close();
  }
};

const acctRow = (ctx: ServerContext, id: string) => {
  return storeRows(ctx).accounts.find((r) => r.id === id);
};

const auditLog = (ctx: ServerContext): string => {
  return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
};

void test('addAccount writes the row and fires onCreated', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = delAcctRunner();
  ctx.runner = runner;
  const seen: string[] = [];
  const res = await addAccount(ctx, 'new@example.com', {
    id: 's5t01',
    onCreated: (id) => seen.push(id),
  });
  assert.deepEqual(res, { id: 's5t01' });
  assert.deepEqual(seen, ['s5t01']);
  // the account row and its shared 150 qps limit committed in one
  // transaction; limits.lua published from the store
  assert.deepEqual(acctRow(ctx, 's5t01'), {
    contact: 'new@example.com',
    id: 's5t01',
    maxProfiles: '20',
    maxUsers: '5',
  });
  assert.equal(
    storeRows(ctx).limits.find((l) => l.key === '@s5t01')?.value,
    '150',
  );
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('["@s5t01"] = 150,'));
  assert.match(auditLog(ctx), / add-account s5t01\n$/);
  // generated id: a + 6 hex
  const gen = await addAccount(ctx, 'gen@example.com');
  assert.match(gen.id, /^a[0-9a-f]{6}$/);
  assert.ok(acctRow(ctx, gen.id) !== undefined);
});

void test('addAccount creates the store on first write', async () => {
  const { ctx } = makeCtx(
    {
      configEnv: FIXTURE.configEnv,
      limitsLua: FIXTURE.limitsLua,
      usersLua: FIXTURE.usersLua,
    },
    FIXTURE_NOW,
  );
  const { runner } = delAcctRunner();
  ctx.runner = runner;
  const res = await addAccount(ctx, 'first@example.com', { id: 'f5t01' });
  assert.equal(res.id, 'f5t01');
  const st = statSync(ctx.dataDb);
  assert.equal(st.mode & 0o777, 0o600);
  assert.equal(acctRow(ctx, 'f5t01')?.contact, 'first@example.com');
});

void test('addAccount publish failure leaves the committed row and audit', async () => {
  const { ctx } = fixtureCtx();
  // limits.lua missing + install denied → the publish fails after the
  // commit and the audit append already ran
  unlinkSync(ctx.limitsLua);
  const { runner } = makeRunner({
    [bin.install]: () => ({ code: 1, stderr: 'install: denied\n' }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const seen: string[] = [];
  await assert.rejects(
    addAccount(ctx, 'fail@example.com', {
      id: 'f9t02',
      onCreated: (id) => seen.push(id),
    }),
    /exited with code 1/,
  );
  // onCreated never fired → no 'account created:' line; the committed
  // row, its limit and the audit line already landed (the drift window
  // the merged transaction narrowed to publish-only)
  assert.deepEqual(seen, []);
  assert.equal(existsSync(ctx.limitsLua), false);
  assert.equal(acctRow(ctx, 'f9t02')?.contact, 'fail@example.com');
  assert.equal(
    storeRows(ctx).limits.find((l) => l.key === '@f9t02')?.value,
    '150',
  );
  assert.match(auditLog(ctx), / add-account f9t02\n$/);
});

void test('addAccount errors keep their kind', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    addAccount(ctx, 'notanemail'),
    nxd('invalid', 'contact must be an email address'),
  );
  await assert.rejects(
    addAccount(ctx, 'c@e.com', { id: 'A_B' }),
    nxd('invalid', 'invalid id: use a-z and 0-9, 2-16 chars'),
  );
  await assert.rejects(
    addAccount(ctx, 'c@e.com', { id: 'a1x' }),
    nxd('conflict', 'account already exists: a1x'),
  );
  await assert.rejects(
    addAccount(ctx, 'a1x@example.com', { id: 'zz9' }),
    nxd('conflict', 'contact already has an account'),
  );
});

void test('setAccountQuota updates the store row verbatim', async () => {
  const { ctx } = fixtureCtx();
  await setAccountQuota(ctx, 'a1x', '9', '30');
  assert.equal(acctRow(ctx, 'a1x')?.maxUsers, '9');
  assert.equal(acctRow(ctx, 'a1x')?.maxProfiles, '30');
  // '08' is decimal 8 ≥ 1 → written verbatim
  await setAccountQuota(ctx, 'b2y', '08', '09');
  assert.equal(acctRow(ctx, 'b2y')?.maxUsers, '08');
  assert.equal(acctRow(ctx, 'b2y')?.maxProfiles, '09');
  // one audit line per write; nothing publishes (quotas feed no file)
  const log = auditLog(ctx);
  assert.match(log, / set-quota a1x 9 30\n/);
  assert.match(log, / set-quota b2y 08 09\n/);
});

void test('setAccountQuota errors keep their kind', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    setAccountQuota(ctx, 'A1x', '5', '5'),
    nxd('invalid', 'account must be a-z0-9'),
  );
  await assert.rejects(
    setAccountQuota(ctx, 'a1x', 'x', '5'),
    nxd('invalid', 'limits must be numbers'),
  );
  await assert.rejects(
    setAccountQuota(ctx, 'a1x', '0', '5'),
    nxd('invalid', 'limits must be at least 1'),
  );
  await assert.rejects(
    setAccountQuota(ctx, 'ghost', '5', '5'),
    nxd('not-found', 'unknown account: ghost'),
  );
  await assert.rejects(
    setAccountQuota(ctx, 'a1x', '1', '30'),
    nxd('limit', 'account uses 2 users, limit too low'),
  );
  await assert.rejects(
    setAccountQuota(ctx, 'a1x', '9', '2'),
    nxd('limit', 'account uses 3 profiles, limit too low'),
  );
});

void test('setAccountQuota missing users.lua reports the empty count', async () => {
  const { ctx } = makeCtx({
    configEnv: FIXTURE.configEnv,
    limitsLua: FIXTURE.limitsLua,
  });
  seedStore(ctx); // post-import state: the store mirrors the lua files
  await assert.rejects(
    setAccountQuota(ctx, 'a1x', '9', '30'),
    nxd('limit', 'account uses  profiles, limit too low'),
  );
});

void test('deleteAccount removes the row, clears the limit, drops groups', async () => {
  const { ctx } = fixtureCtx();
  seedStore(ctx, fixtureRows({ accounts: parseAccountRows(ACCTS_C3Z) }));
  const { calls, runner, txns } = delAcctRunner({ groups: '2\n' });
  ctx.runner = runner;
  await deleteAccount(ctx, 'c3z');
  const rows = storeRows(ctx);
  assert.ok(!rows.accounts.some((r) => r.id === 'c3z'));
  assert.ok(rows.accounts.some((r) => r.id === 'a1x'));
  assert.ok(!rows.limits.some((l) => l.key === '@c3z'));
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('@c3z'));
  assert.match(auditLog(ctx), / del-account c3z\n$/);
  // own_drop transaction over aa_/ad_ groups, then reloadlists
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'aa_c3z', 'ad_c3z'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
  assert.ok(
    calls.some((c) => c.argv[0] === bin.pihole && c.argv[1] === 'reloadlists'),
  );
});

void test('deleteAccount without own groups skips drop and reload', async () => {
  const { ctx } = fixtureCtx();
  seedStore(ctx, fixtureRows({ accounts: parseAccountRows(ACCTS_C3Z) }));
  const { calls, runner, txns } = delAcctRunner();
  ctx.runner = runner;
  await deleteAccount(ctx, 'c3z');
  assert.equal(txns.length, 0);
  assert.ok(
    !calls.some((c) => c.argv[0] === bin.pihole && c.argv[1] === 'reloadlists'),
  );
});

void test('deleteAccount errors keep their kind', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    deleteAccount(ctx, 'Bad'),
    nxd('invalid', 'invalid name: Bad'),
  );
  await assert.rejects(
    deleteAccount(ctx, 'ghost'),
    nxd('not-found', 'unknown account: ghost'),
  );
  await assert.rejects(
    deleteAccount(ctx, 'a1x'),
    nxd(
      'conflict',
      'account a1x still has users: a1x_liisa a1x_matti \ndelete them first with del-user.',
    ),
  );
});
