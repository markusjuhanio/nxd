import assert from 'node:assert/strict';
// tests/api/server/ratelimit.test.ts — the sliding-window limiter
// behind POST /api/report: max per window, window expiry, per-key
// isolation and the >4096-key sweep. Pure calls with fixed nowMs.
import { test } from 'node:test';

import { createRateLimiter } from '../../../api/server/ratelimit.ts';

const HOUR = 60 * 60 * 1000;

void test('rate limiter allows up to max hits inside the window', () => {
  const limiter = createRateLimiter({ max: 3, windowMs: HOUR });
  assert.equal(limiter.allow('ip', 0), true);
  assert.equal(limiter.allow('ip', 1), true);
  assert.equal(limiter.allow('ip', 2), true);
  assert.equal(limiter.allow('ip', 3), false);
  assert.equal(limiter.allow('ip', 4), false);
});

void test('rate limiter lets a hit through again once the window passes', () => {
  const limiter = createRateLimiter({ max: 2, windowMs: HOUR });
  assert.equal(limiter.allow('ip', 0), true);
  assert.equal(limiter.allow('ip', 1), true);
  assert.equal(limiter.allow('ip', 2), false);
  // a hit exactly windowMs old has expired (nowMs - t < windowMs):
  // at t=HOUR only the t=1 hit still counts
  assert.equal(limiter.allow('ip', HOUR), true);
  // at HOUR+1 the t=1 hit has expired too — the window slides, so the
  // limiter allows one new hit before blocking again
  assert.equal(limiter.allow('ip', HOUR + 1), true);
  assert.equal(limiter.allow('ip', HOUR + 2), false);
});

void test('rate limiter counts keys independently', () => {
  const limiter = createRateLimiter({ max: 1, windowMs: HOUR });
  assert.equal(limiter.allow('a', 0), true);
  assert.equal(limiter.allow('a', 1), false);
  assert.equal(limiter.allow('b', 1), true);
  assert.equal(limiter.allow('b', 2), false);
});

void test('rate limiter stays correct across the 4096-key sweep', () => {
  const limiter = createRateLimiter({ max: 2, windowMs: HOUR });
  assert.equal(limiter.allow('watched', 0), true);
  // grow the map past the sweep threshold with already-expired keys —
  // the sweep drops them and a live key keeps its count
  for (let i = 0; i < 5000; i++) {
    limiter.allow(`stale-${i}`, -2 * HOUR);
  }
  assert.equal(limiter.allow('watched', 1), true);
  assert.equal(limiter.allow('watched', 2), false);
  assert.equal(limiter.allow('fresh', 2), true);
});
