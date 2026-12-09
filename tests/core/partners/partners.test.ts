// Tests for core/partners/partners.ts — the partner reads behind
// show-partners (listPartners/getPartner).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getPartner, listPartners } from '../../../core/partners/partners.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { fixtureCtx, makeCtx } from '../../helpers.ts';

// msp1 owns c1/c2, msp2 owns c3, d1 is direct; msp3 has no accounts
const ROWS = {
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
    { contact: 'm3@example.com', id: 'msp3', name: 'MSP Three' },
  ],
};

void test('listPartners returns summaries in id order with member accounts', () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  assert.deepEqual(listPartners(ctx), [
    {
      accounts: ['c1', 'c2'],
      contact: 'm1@example.com',
      id: 'msp1',
      name: 'MSP One',
    },
    {
      accounts: ['c3'],
      contact: 'm2@example.com',
      id: 'msp2',
      name: 'MSP Two',
    },
    {
      accounts: [],
      contact: 'm3@example.com',
      id: 'msp3',
      name: 'MSP Three',
    },
  ]);
});

void test('listPartners on a missing store returns empty', () => {
  const { ctx } = makeCtx({});
  assert.deepEqual(listPartners(ctx), []);
});

void test('getPartner returns one summary and typed errors', () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  assert.deepEqual(getPartner(ctx, 'msp2'), {
    accounts: ['c3'],
    contact: 'm2@example.com',
    id: 'msp2',
    name: 'MSP Two',
  });
  assert.throws(
    () => getPartner(ctx, 'Bad'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'invalid partner: use a-z and 0-9, 2-16 chars');
      return true;
    },
  );
  assert.throws(
    () => getPartner(ctx, 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'unknown partner: ghost');
      return true;
    },
  );
});
