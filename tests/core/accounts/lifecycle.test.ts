// Tests for core/accounts/lifecycle.ts — the typed account write side
// on the SQLite store (core/commands split step 4; roadmap 2 b2-2).
// File-content asserts became store-row asserts; exact
// stdout/stderr/exit pinning lives in tests/commands/users/<cmd>.test.ts.

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { StoreRows } from '../../../core/store/rows.ts';

import {
  addAccount,
  deleteAccount,
  setAccountPartner,
  setAccountQuota,
} from '../../../core/accounts/lifecycle.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore, readStore } from '../../../core/store/db.ts';
import { loadStoreRows } from '../../../core/store/rows.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import {
  ACCTS_C3Z,
  cpHandler,
  fixtureCtx,
  fixtureRows,
  installHandler,
  makeCtx,
  makeRunner,
  ownRows,
  programPaths,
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
  const seen: string[] = [];
  const res = await addAccount(ctx, 'new@example.com', {
    id: 's5t01',
    onCreated: (id) => seen.push(id),
  });
  assert.deepEqual(res, { id: 's5t01' });
  assert.deepEqual(seen, ['s5t01']);
  // the account row and its shared 150 qps limit committed in one
  // transaction; the bundle republished from the store
  assert.deepEqual(acctRow(ctx, 's5t01'), {
    contact: 'new@example.com',
    id: 's5t01',
    maxProfiles: '20',
    maxUsers: '5',
    partnerId: null,
  });
  assert.equal(
    storeRows(ctx).limits.find(
      (l) => l.scope === 'account' && l.acct === 's5t01',
    )?.value,
    '150',
  );
  assert.match(auditLog(ctx), / add-account s5t01\n$/);
  // generated id: a + 6 hex
  const gen = await addAccount(ctx, 'gen@example.com');
  assert.match(gen.id, /^a[0-9a-f]{6}$/);
  assert.ok(acctRow(ctx, gen.id) !== undefined);
});

void test('addAccount creates the store on first write', async () => {
  const { ctx } = makeCtx({ configEnv: 'DOMAIN=example.com\n' });
  const { runner } = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.install]: installHandler,
  });
  ctx.dependencies.runner = runner;
  const res = await addAccount(ctx, 'first@example.com', { id: 'f5t01' });
  assert.equal(res.id, 'f5t01');
  const st = statSync(ctx.dataDb);
  assert.equal(st.mode & 0o777, 0o600);
  assert.equal(acctRow(ctx, 'f5t01')?.contact, 'first@example.com');
});

void test('addAccount publish failure leaves the committed row and audit', async () => {
  const { ctx } = fixtureCtx();
  // install denied → the bundle publish fails after the commit and the
  // audit append already ran
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1, stderr: 'install: denied\n' }),
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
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
  assert.equal(acctRow(ctx, 'f9t02')?.contact, 'fail@example.com');
  assert.equal(
    storeRows(ctx).limits.find(
      (l) => l.scope === 'account' && l.acct === 'f9t02',
    )?.value,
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
  // a control byte inside the contact — \s alone misses it
  await assert.rejects(
    addAccount(ctx, 'a\x1b@b.com'),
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

// Partner fixtures: two partners, accounts sharing one contact inside
// msp1, a direct account and an msp2 account for the cross-partner
// cases.
const PARTNER_ROWS: StoreRows = fixtureRows({
  accounts: [
    {
      contact: 'shared@example.com',
      id: 'c1',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
    {
      contact: 'shared@example.com',
      id: 'c2',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
    {
      contact: 'other@example.com',
      id: 'c3',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp2',
    },
    {
      contact: 'solo@example.com',
      id: 'd1',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: null,
    },
  ],
  partners: [
    { contact: 'm1@example.com', id: 'msp1', name: 'MSP One' },
    { contact: 'm2@example.com', id: 'msp2', name: 'MSP Two' },
  ],
});

void test('addAccount contact rule is partner-scoped', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  // same contact inside the same partner → allowed
  const res = await addAccount(ctx, 'shared@example.com', {
    id: 'c4',
    partnerId: 'msp1',
  });
  assert.equal(res.id, 'c4');
  assert.equal(acctRow(ctx, 'c4')?.partnerId, 'msp1');
  // same contact under a different partner → conflict
  await assert.rejects(
    addAccount(ctx, 'shared@example.com', { id: 'c5', partnerId: 'msp2' }),
    nxd('conflict', 'contact already has an account'),
  );
  // same contact on a direct account → conflict (direct shares with nobody)
  await assert.rejects(
    addAccount(ctx, 'shared@example.com', { id: 'c6' }),
    nxd('conflict', 'contact already has an account'),
  );
  // a fresh contact on a direct account still works
  const res2 = await addAccount(ctx, 'fresh@example.com', { id: 'd2' });
  assert.equal(res2.id, 'd2');
  // unknown partner → not-found
  await assert.rejects(
    addAccount(ctx, 'x@example.com', { id: 'c7', partnerId: 'ghost' }),
    nxd('not-found', 'unknown partner: ghost'),
  );
  // bad partner id shape → invalid
  await assert.rejects(
    addAccount(ctx, 'x@example.com', { id: 'c8', partnerId: 'BAD' }),
    nxd('invalid', 'invalid partner: use a-z and 0-9, 2-16 chars'),
  );
});

void test('setAccountPartner assigns, unassigns and guards the contact', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  // d1 (direct, own contact) → msp1
  await setAccountPartner(ctx, 'd1', 'msp1');
  assert.equal(acctRow(ctx, 'd1')?.partnerId, 'msp1');
  assert.match(auditLog(ctx), / set-partner d1 msp1\n$/);
  // back to direct
  await setAccountPartner(ctx, 'd1', null);
  assert.equal(acctRow(ctx, 'd1')?.partnerId, null);
  assert.match(auditLog(ctx), / set-partner d1 direct\n$/);
  // c3 (msp2, own contact) → msp1 is fine — its contact is unique
  await setAccountPartner(ctx, 'c3', 'msp1');
  assert.equal(acctRow(ctx, 'c3')?.partnerId, 'msp1');
  // c1 → msp2 would leave 'shared@' split across msp1 and msp2 → conflict
  await assert.rejects(
    setAccountPartner(ctx, 'c1', 'msp2'),
    nxd(
      'conflict',
      'contact is shared with accounts under a different partner',
    ),
  );
  // unassigning one of the shared-contact pair to direct → conflict too
  await assert.rejects(
    setAccountPartner(ctx, 'c1', null),
    nxd(
      'conflict',
      'contact is shared with accounts under a different partner',
    ),
  );
  // errors keep their kind
  await assert.rejects(
    setAccountPartner(ctx, 'ghost', 'msp1'),
    nxd('not-found', 'unknown account: ghost'),
  );
  await assert.rejects(
    setAccountPartner(ctx, 'd1', 'ghost'),
    nxd('not-found', 'unknown partner: ghost'),
  );
  await assert.rejects(
    setAccountPartner(ctx, 'd1', 'BAD'),
    nxd('invalid', 'invalid partner: use a-z and 0-9, 2-16 chars'),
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
  // one audit line per write
  const log = auditLog(ctx);
  assert.match(log, / set-quota a1x 9 30\n/);
  assert.match(log, / set-quota b2y 08 09\n/);
});

void test('setAccountQuota errors keep their kind', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    setAccountQuota(ctx, 'A1x', '5', '5'),
    nxd('invalid', 'invalid account ID: A1x'),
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

void test('deleteAccount removes the row, clears the limit, drops own rows', async () => {
  const { ctx } = fixtureCtx();
  seedStore(ctx, fixtureRows({ accounts: ACCTS_C3Z }));
  // the account's own-domain rows drop in the same transaction as the
  // row delete; other targets' rows survive
  ownRows(ctx, [
    {
      acct: 'c3z',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'bad.example.com',
      profile: '',
      user: '',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'ok.example.com',
      profile: '',
      user: '',
    },
  ]);
  await deleteAccount(ctx, 'c3z');
  const rows = storeRows(ctx);
  assert.ok(!rows.accounts.some((r) => r.id === 'c3z'));
  assert.ok(rows.accounts.some((r) => r.id === 'a1x'));
  assert.ok(
    !rows.limits.some((l) => l.scope === 'account' && l.acct === 'c3z'),
  );
  assert.match(auditLog(ctx), / del-account c3z\n/);
  assert.deepEqual(
    (readStore(ctx.dataDb, listOwnDomainRows) ?? []).map(
      (r) => `${r.level}:${r.acct}`,
    ),
    ['account:a1x'],
  );
});

void test('deleteAccount writes no separate own-domain audit', async () => {
  const { ctx } = fixtureCtx();
  seedStore(ctx, fixtureRows({ accounts: ACCTS_C3Z }));
  await deleteAccount(ctx, 'c3z');
  // the drop rides the del-account transaction — one audit line only
  assert.equal(auditLog(ctx).includes('own-domain'), false);
});

void test('deleteAccount errors keep their kind', async () => {
  const { ctx } = fixtureCtx();
  await assert.rejects(
    deleteAccount(ctx, '123'),
    nxd('invalid', 'invalid account ID: 123'),
  );
  await assert.rejects(
    deleteAccount(ctx, 'ghost'),
    nxd('not-found', 'unknown account: ghost'),
  );
  await assert.rejects(
    deleteAccount(ctx, 'a1x'),
    nxd(
      'conflict',
      'account a1x still has users: liisa matti \ndelete them first with del-user.',
    ),
  );
});
