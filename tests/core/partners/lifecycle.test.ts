// Tests for core/partners/lifecycle.ts — the typed partner write side
// on the SQLite store (add/delete partner). File-content asserts are
// store-row asserts; exact stdout/stderr/exit pinning lives in
// tests/commands/users/<cmd>.test.ts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { StoreRows } from '../../../core/store/rows.ts';

import { addPartner, deletePartner } from '../../../core/partners/lifecycle.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore } from '../../../core/store/db.ts';
import { loadStoreRows } from '../../../core/store/rows.ts';
import { fixtureCtx } from '../../helpers.ts';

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

const partnerRow = (ctx: ServerContext, id: string) => {
  return storeRows(ctx).partners.find((r) => r.id === id);
};

const auditLog = (ctx: ServerContext): string => {
  return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
};

// two partners; msp1 owns c1/c2, msp2 owns c3, d1 is a direct account
const PARTNER_ROWS: Partial<StoreRows> = {
  accounts: [
    {
      contact: 'c1@example.com',
      id: 'c1',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
    {
      contact: 'c2@example.com',
      id: 'c2',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp1',
    },
    {
      contact: 'c3@example.com',
      id: 'c3',
      maxProfiles: '20',
      maxUsers: '5',
      partnerId: 'msp2',
    },
    {
      contact: 'd1@example.com',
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
};

void test('addPartner validation and happy path', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  await assert.rejects(
    addPartner(ctx, 'Bad', 'Name', 'n@example.com'),
    nxd('invalid', 'invalid id: use a-z and 0-9, 2-16 chars'),
  );
  await assert.rejects(
    addPartner(ctx, 'direct', 'Name', 'n@example.com'),
    nxd('invalid', '"direct" is reserved'),
  );
  await assert.rejects(
    addPartner(ctx, 'ok01', '', 'n@example.com'),
    nxd('invalid', 'name must be 1-200 characters without control characters'),
  );
  await assert.rejects(
    addPartner(ctx, 'ok01', 'Na\x07me', 'n@example.com'),
    nxd('invalid', 'name must be 1-200 characters without control characters'),
  );
  await assert.rejects(
    addPartner(ctx, 'ok01', 'Name', 'notanemail'),
    nxd('invalid', 'contact must be an email address'),
  );
  await assert.rejects(
    addPartner(ctx, 'msp1', 'Other', 'o@example.com'),
    nxd('conflict', 'partner already exists: msp1'),
  );

  const res = await addPartner(ctx, 'ok01', 'OK Partner', 'ok@example.com');
  assert.deepEqual(res, { id: 'ok01' });
  assert.deepEqual(partnerRow(ctx, 'ok01'), {
    contact: 'ok@example.com',
    id: 'ok01',
    name: 'OK Partner',
  });
  assert.match(auditLog(ctx), / add-partner ok01\n$/);
});

void test('deletePartner refuses unknown and non-empty partners', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  await assert.rejects(
    deletePartner(ctx, 'ghost'),
    nxd('not-found', 'unknown partner: ghost'),
  );
  await assert.rejects(
    deletePartner(ctx, 'msp1'),
    nxd(
      'conflict',
      'partner msp1 still has accounts: c1 c2\n' +
        'reassign or delete them first with set-partner / del-account.',
    ),
  );
  // msp2 has c3 — the same refusal lists it
  await assert.rejects(
    deletePartner(ctx, 'msp2'),
    nxd(
      'conflict',
      'partner msp2 still has accounts: c3\n' +
        'reassign or delete them first with set-partner / del-account.',
    ),
  );
  await assert.rejects(
    deletePartner(ctx, 'Bad'),
    nxd('invalid', 'invalid partner: use a-z and 0-9, 2-16 chars'),
  );
});

void test('deletePartner removes an empty partner', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  await addPartner(ctx, 'empty1', 'Empty', 'e@example.com');
  await deletePartner(ctx, 'empty1');
  assert.equal(partnerRow(ctx, 'empty1'), undefined);
  assert.match(auditLog(ctx), / del-partner empty1\n$/);
  // the member partners survive
  assert.notEqual(partnerRow(ctx, 'msp1'), undefined);
});

void test('addPartner contact is not unique across partners', async () => {
  const { ctx } = fixtureCtx({ rows: PARTNER_ROWS });
  // partner contacts share no uniqueness rule — same email as msp1's
  const res = await addPartner(ctx, 'ok02', 'Other', 'm1@example.com');
  assert.equal(res.id, 'ok02');
});
