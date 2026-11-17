// Tests for core/accounts/show-account.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { showAccount } from '../../../core/accounts/show-account.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('show-account', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(showAccount(ctx, ['a1x'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'account: a1x',
      '  a1x@example.com',
      'users 2/5 · profiles 3/20 · shared limit: 500 qps',
      '',
      'a1x_liisa · per-profile limit: 100 qps',
      '  default   10.200.1.1/32',
      '  kids      10.200.1.2/32',
      '',
      'a1x_matti · per-profile limit: none',
      '  default   10.200.2.1/32',
    ].join('\n') + '\n',
  );
});

void test('show-account errors and empty account', () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(showAccount(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-account <account>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(showAccount(ctx, ['Bad'], io2), 1);
  assert.equal(errText(err2), 'account must be a-z0-9\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(showAccount(ctx, ['none'], io3), 1);
  assert.equal(errText(err3), 'unknown account: none\n');
});
