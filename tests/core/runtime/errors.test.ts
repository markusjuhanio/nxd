// Tests for core/runtime/errors.ts — NxdError kind + message, errText.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errText, NxdError } from '../../../core/runtime/errors.ts';

void test('NxdError', () => {
  const err = new NxdError('not-found', 'no profile owns 10.1.2.3');
  assert.ok(err instanceof Error);
  assert.equal(err.kind, 'not-found');
  assert.equal(err.message, 'no profile owns 10.1.2.3');
});

void test('errText', () => {
  assert.equal(errText(new Error('boom')), 'boom');
  assert.equal(errText('plain string'), 'plain string');
  assert.equal(errText(42), '42');
});
