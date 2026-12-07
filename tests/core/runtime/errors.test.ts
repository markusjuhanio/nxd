// Tests for core/runtime/errors.ts — NxdError kind + message, errorText.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorText, NxdError } from '../../../core/runtime/errors.ts';

void test('NxdError', () => {
  const err = new NxdError('not-found', 'no profile owns 10.1.2.3');
  assert.ok(err instanceof Error);
  assert.equal(err.kind, 'not-found');
  assert.equal(err.message, 'no profile owns 10.1.2.3');
});

void test('errorText', () => {
  assert.equal(errorText(new Error('boom')), 'boom');
  assert.equal(errorText('plain string'), 'plain string');
  assert.equal(errorText(42), '42');
});
