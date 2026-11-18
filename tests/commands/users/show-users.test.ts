// Tests for commands/users/show-users.ts — exact stdout/stderr/exit code
// via runMain. The text checks moved unchanged from the deleted
// tests/core/users/show-users.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-users.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('show-users', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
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
