// Tests for core/accounts/set-quota.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { setQuota } from '../../../core/accounts/set-quota.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('set-quota happy path and limits', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  // a1x uses 2 users / 3 profile rows → 9/30 accepted, 1 user / 2 profiles rejected
  assert.equal(setQuota(ctx, ['a1x', '9', '30'], io), 0);
  assert.equal(outText(out), 'quota for a1x: 9 users, 30 profiles\n');
  assert.equal(errText(err), '');
  assert.ok(
    readFileSync(ctx.accountsLua, 'utf8').includes(
      'id="a1x", contact="a1x@example.com", max_users=9, max_profiles=30',
    ),
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(setQuota(ctx, ['a1x', '1', '30'], io2), 1);
  assert.equal(errText(err2), 'account uses 2 users, limit too low\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(setQuota(ctx, ['a1x', '9', '2'], io3), 1);
  assert.equal(errText(err3), 'account uses 3 profiles, limit too low\n');
});

void test('set-quota validation and decimal [ ]', () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(setQuota(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: set-quota <account> <max-users> <max-profiles>\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(setQuota(ctx, ['A1x', '5', '5'], io2), 1);
  assert.equal(errText(err2), 'account must be a-z0-9\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(setQuota(ctx, ['a1x', 'x', '5'], io3), 1);
  assert.equal(errText(err3), 'limits must be numbers\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(setQuota(ctx, ['a1x', '0', '5'], io4), 1);
  assert.equal(errText(err4), 'limits must be at least 1\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(setQuota(ctx, ['ghost', '5', '5'], io5), 1);
  assert.equal(errText(err5), 'unknown account: ghost\n');
  // '08' is decimal 8 ≥ 1 → accepted, echoed verbatim
  const { io: io6, out: out6 } = makeIo();
  assert.equal(setQuota(ctx, ['b2y', '08', '09'], io6), 0);
  assert.equal(outText(out6), 'quota for b2y: 08 users, 09 profiles\n');
});
