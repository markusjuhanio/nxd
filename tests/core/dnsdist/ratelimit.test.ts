// Tests for core/dnsdist/ratelimit.ts — ratelimit.inc read side.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readRatelimit } from '../../../core/dnsdist/ratelimit.ts';
import { makeCtx } from '../../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('readRatelimit', () => {
  const { ctx } = makeCtx(
    { ratelimitStats: 'ip=10\nu1=5\n@a1x=3\nu2=bad\nnoequals\n' },
    NOW,
  );
  const r = readRatelimit(ctx);
  assert.equal(r.ip, 10);
  assert.equal(r.user, 8); // 5 + 3 + 0(bad) + 0(noequals)
  // sort -rn: 10 ip first, then 5, 3; the two zero rows fall to the
  // last-resort whole-line compare which honors -r → byte-DESCENDING
  assert.deepEqual(r.entries, [
    { key: 'ip', value: '10' },
    { key: 'u1', value: '5' },
    { key: '@a1x', value: '3' },
    { key: 'u2', value: 'bad' },
    // awk $1 of ' noequals' is 'noequals', $2 empty → value/key swap
    { key: '', value: 'noequals' },
  ]);
  // missing file → zeros, no rows (bash [ -r ] guard)
  const { ctx: ctx2 } = makeCtx({}, NOW);
  const r2 = readRatelimit(ctx2);
  assert.deepEqual(r2, { entries: [], ip: 0, user: 0 });
});

void test('readRatelimit key=value edge (awk -F= $1/$2)', () => {
  const { ctx } = makeCtx(
    // $2 is only up to the SECOND '='; a third field is dropped by awk
    { ratelimitStats: 'k=7=extra\nip=4\n' },
    NOW,
  );
  const r = readRatelimit(ctx);
  assert.equal(r.ip, 4);
  assert.equal(r.user, 7);
  assert.deepEqual(r.entries[0], { key: 'k', value: '7' });
  assert.deepEqual(r.entries[1], { key: 'ip', value: '4' });
});
