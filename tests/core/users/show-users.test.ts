// Tests for core/users/show-users.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { showUsers } from '../../../core/users/show-users.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('show-users', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(showUsers(ctx, [], io), 0);
  assert.equal(errText(err), '');
  // sort -k1,1 -k2,2 -k4,4V; shared/per-profile lim() = "N qps"|"none"
  assert.equal(
    outText(out),
    [
      'a1x · shared limit: 500 qps',
      '  a1x_liisa · per-profile limit: 100 qps',
      '    default   10.200.1.1/32',
      '    kids      10.200.1.2/32',
      '  a1x_matti · per-profile limit: none',
      '    default   10.200.2.1/32',
      '',
      'b2y · shared limit: none',
      '  b2y_anna · per-profile limit: 0 qps',
      '    default   10.201.1.1/32',
      '',
    ].join('\n'),
  );
});
