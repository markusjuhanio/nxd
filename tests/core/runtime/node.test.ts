// Tests for core/runtime/node.ts — the major guard every entry point calls first.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertRequiredNodeMajor,
  isRequiredNodeMajor,
  REQUIRED_NODE_MAJOR,
} from '../../../core/runtime/node.ts';

void test('isRequiredNodeMajor accepts only the pinned major', () => {
  assert.equal(REQUIRED_NODE_MAJOR, 26);
  assert.equal(isRequiredNodeMajor('26.13.1'), true);
  assert.equal(isRequiredNodeMajor('26'), true);
  assert.equal(isRequiredNodeMajor('25.9.0'), false);
  assert.equal(isRequiredNodeMajor('24.10.0'), false);
  assert.equal(isRequiredNodeMajor('27.0.0'), false);
});

void test('assertRequiredNodeMajor passes on the running Node', () => {
  // would process.exit(1) on a mismatch — safe here because tests run on the
  // pinned major (verified by isRequiredNodeMajor above and the test run itself)
  assertRequiredNodeMajor();
});
