// Tests for commands/users/show-partners.ts — exact stdout/stderr/exit
// code via runMain.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-partners.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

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

void test('show-partners lists partners and member accounts', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'msp1 — MSP One',
      '  contact: m1@example.com',
      '  accounts: c1 c2',
      'msp2 — MSP Two',
      '  contact: m2@example.com',
      '  accounts: c3',
      'msp3 — MSP Three',
      '  contact: m3@example.com',
      '  accounts: none',
      '',
    ].join('\n'),
  );
});

void test('show-partners one partner and errors', async () => {
  const { ctx } = fixtureCtx({ rows: ROWS });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['msp3'], io), 0);
  assert.equal(
    stdoutText(out),
    [
      'msp3 — MSP Three',
      '  contact: m3@example.com',
      '  accounts: none',
      '',
    ].join('\n'),
  );
  const { err, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad'], io2), 1);
  assert.equal(
    stderrText(err),
    'invalid partner: use a-z and 0-9, 2-16 chars\n',
  );
  const { err: e2, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], i3), 1);
  assert.equal(stderrText(e2), 'unknown partner: ghost\n');
});

void test('show-partners missing store and empty partner set', async () => {
  const { ctx } = makeCtx({});
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'no partners\n');
  // a seeded store with no partners prints the same
  const { ctx: ctx2 } = fixtureCtx();
  const { io: io2, out: o2 } = makeIo();
  assert.equal(await runMain(main, ctx2, [], io2), 0);
  assert.equal(stdoutText(o2), 'no partners\n');
});
