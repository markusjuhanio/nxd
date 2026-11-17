// Tests for core/accounts/show-accounts.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { showAccounts } from '../../../core/accounts/show-accounts.ts';
import {
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  makeCtx,
  makeIo,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('show-accounts', () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(showAccounts(ctx, [], io), 0);
  assert.equal(
    outText(out),
    [
      'ACCOUNT   USERS  PROFILES  QPS',
      'a1x       2/5    3/20      500',
      '  a1x@example.com',
      'b2y       1/3    1/10      -',
      '  b2y@example.com',
    ].join('\n') + '\n',
  );
});

void test('show-accounts missing file', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua }, NOW);
  const { io, out } = makeIo();
  assert.equal(showAccounts(ctx, [], io), 0);
  assert.equal(outText(out), 'no accounts\n');
});
