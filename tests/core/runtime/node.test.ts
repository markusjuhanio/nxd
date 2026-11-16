// Tests for core/runtime/node.ts — the major guard every entry point calls first.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertNodeMajor,
  NODE_MAJOR,
  nodeMajorOk,
} from '../../../core/runtime/node.ts';

void test('nodeMajorOk accepts only the pinned major', () => {
  assert.equal(NODE_MAJOR, 26);
  assert.equal(nodeMajorOk('26.13.1'), true);
  assert.equal(nodeMajorOk('26'), true);
  assert.equal(nodeMajorOk('25.9.0'), false);
  assert.equal(nodeMajorOk('24.10.0'), false);
  assert.equal(nodeMajorOk('27.0.0'), false);
});

void test('assertNodeMajor passes on the running Node', () => {
  // would process.exit(1) on a mismatch — safe here because tests run on the
  // pinned major (verified by nodeMajorOk above and the test run itself)
  assertNodeMajor();
});
