// Tests for core/accounts/lifecycle.ts — the typed account write side
// (core/commands split step 4). Exact stdout/stderr/exit pinning lives
// in tests/commands/users/<cmd>.test.ts.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  addAccount,
  deleteAccount,
  setAccountQuota,
} from '../../../core/accounts/lifecycle.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  ACCTS_C3Z,
  bin,
  delAcctRunner,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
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
  const accounts = readFileSync(ctx.accountsLua, 'utf8');
  assert.ok(
    accounts.includes(
      '{ id="s5t01", contact="new@example.com", max_users=5, max_profiles=20 },',
    ),
  );
  // applyLimit wrote the shared 150 qps account limit
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('["@s5t01"] = 150,'));
  // generated id: a + 6 hex
  const gen = await addAccount(ctx, 'gen@example.com');
  assert.match(gen.id, /^a[0-9a-f]{6}$/);
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes(`id="${gen.id}"`));
});

void test('addAccount creates missing accounts.lua', async () => {
  const { ctx } = makeCtx(
    {
      configEnv: FIXTURE.configEnv,
      limitsLua: FIXTURE.limitsLua,
      usersLua: FIXTURE.usersLua,
    },
    FIXTURE_NOW,
  );
  seedStore(ctx); // post-import state: the store mirrors the lua files
  const { runner } = delAcctRunner();
  ctx.runner = runner;
  const res = await addAccount(ctx, 'first@example.com', { id: 'f5t01' });
  assert.equal(res.id, 'f5t01');
  const st = statSync(ctx.accountsLua);
  assert.equal(st.mode & 0o777, 0o640);
  assert.equal(
    readFileSync(ctx.accountsLua, 'utf8'),
    'return {\n{ id="f5t01", contact="first@example.com", max_users=5, max_profiles=20 },\n}\n',
  );
});

void test('addAccount fires onCreated before an applyLimit failure', async () => {
  const { ctx } = fixtureCtx();
  // limits.lua missing + install denied → applyLimit's publish fails
  // after the commit and the audit append already ran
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
  // 'account created:' still went out like today's write before :32;
  // the publish failed — limits.lua stays absent while the committed
  // store row and the audit line already landed (the drift window)
  assert.deepEqual(seen, ['f9t02']);
  assert.equal(existsSync(ctx.limitsLua), false);
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / rate-limit @f9t02 150\n$/);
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

void test('setAccountQuota rewrites the limits verbatim', () => {
  const { ctx } = fixtureCtx();
  setAccountQuota(ctx, 'a1x', '9', '30');
  assert.ok(
    readFileSync(ctx.accountsLua, 'utf8').includes(
      'id="a1x", contact="a1x@example.com", max_users=9, max_profiles=30',
    ),
  );
  // '08' is decimal 8 ≥ 1 → written verbatim
  setAccountQuota(ctx, 'b2y', '08', '09');
  assert.ok(
    readFileSync(ctx.accountsLua, 'utf8').includes(
      'id="b2y", contact="b2y@example.com", max_users=08, max_profiles=09',
    ),
  );
});

void test('setAccountQuota errors keep their kind', () => {
  const { ctx } = fixtureCtx();
  assert.throws(
    () => {
      setAccountQuota(ctx, 'A1x', '5', '5');
    },
    nxd('invalid', 'account must be a-z0-9'),
  );
  assert.throws(
    () => {
      setAccountQuota(ctx, 'a1x', 'x', '5');
    },
    nxd('invalid', 'limits must be numbers'),
  );
  assert.throws(
    () => {
      setAccountQuota(ctx, 'a1x', '0', '5');
    },
    nxd('invalid', 'limits must be at least 1'),
  );
  assert.throws(
    () => {
      setAccountQuota(ctx, 'ghost', '5', '5');
    },
    nxd('not-found', 'unknown account: ghost'),
  );
  assert.throws(
    () => {
      setAccountQuota(ctx, 'a1x', '1', '30');
    },
    nxd('limit', 'account uses 2 users, limit too low'),
  );
  assert.throws(
    () => {
      setAccountQuota(ctx, 'a1x', '9', '2');
    },
    nxd('limit', 'account uses 3 profiles, limit too low'),
  );
});

void test('setAccountQuota missing users.lua reports the empty count', () => {
  const { ctx } = makeCtx({
    accountsLua: FIXTURE.accountsLua,
    configEnv: FIXTURE.configEnv,
    limitsLua: FIXTURE.limitsLua,
  });
  assert.throws(
    () => {
      setAccountQuota(ctx, 'a1x', '9', '30');
    },
    nxd('limit', 'account uses  profiles, limit too low'),
  );
});

void test('deleteAccount removes the row, clears the limit, drops groups', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { calls, runner, txns } = delAcctRunner({ groups: '2\n' });
  ctx.runner = runner;
  await deleteAccount(ctx, 'c3z');
  const accounts = readFileSync(ctx.accountsLua, 'utf8');
  assert.ok(!accounts.includes('id="c3z"'));
  assert.ok(accounts.includes('id="a1x"'));
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('@c3z'));
  // own_drop transaction over aa_/ad_ groups, then reloadlists
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'aa_c3z', 'ad_c3z'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
  assert.ok(
    calls.some((c) => c.argv[0] === bin.pihole && c.argv[1] === 'reloadlists'),
  );
});

void test('deleteAccount without own groups skips drop and reload', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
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
