// Tests for core/checks/since.ts — check-since.inc read side.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkSince } from '../../../core/checks/since.ts';
import { makeCtx } from '../../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('checkSince', () => {
  const nowSec = Math.floor(NOW / 1000);
  // no reset file → 24 h ago
  const { ctx } = makeCtx({}, NOW);
  const s1 = checkSince(ctx, nowSec);
  assert.equal(s1.sinceSec, nowSec - 86400);
  // reset newer than 24 h ago wins
  const { ctx: ctx2 } = makeCtx({ checkReset: `${nowSec - 3600}\n` }, NOW);
  assert.equal(checkSince(ctx2, nowSec).sinceSec, nowSec - 3600);
  // older reset loses
  const { ctx: ctx3 } = makeCtx({ checkReset: `${nowSec - 90000}\n` }, NOW);
  assert.equal(checkSince(ctx3, nowSec).sinceSec, nowSec - 86400);
  // non-integer content is ignored like the bash 2>/dev/null test
  const { ctx: ctx4 } = makeCtx({ checkReset: 'garbage\n' }, NOW);
  assert.equal(checkSince(ctx4, nowSec).sinceSec, nowSec - 86400);
});
