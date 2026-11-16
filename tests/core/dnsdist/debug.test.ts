// Tests for core/dnsdist/debug.ts — the debug.lua read patterns and the
// S5 writers.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  debugEntries,
  parseDebugLua,
  renderDebugLua,
} from '../../../core/dnsdist/debug.ts';
import { FIXTURE } from '../../helpers.ts';

void test('parseDebugLua', () => {
  const m = parseDebugLua(FIXTURE.debugLua);
  assert.equal(m.get('a1x_liisa'), 1893456000);
  assert.equal(m.has('other'), false);
  // leading whitespace and the exact ' = ' separator (debug-user.sh:28)
  const m2 = parseDebugLua('return {\n\t["u1"] = 5,\n  ["u2"]  = 6,\n}\n');
  assert.equal(m2.get('u1'), 5);
  assert.equal(m2.has('u2'), false); // two spaces before = rejected
});

void test('debugEntries / renderDebugLua', () => {
  const entries = debugEntries(FIXTURE.debugLua);
  assert.deepEqual(entries, [['a1x_liisa', '1893456000']]);
  const text = renderDebugLua([
    ['u1', '5'],
    ['u2', '007'],
  ]);
  assert.equal(text, 'return {\n  ["u1"] = 5,\n  ["u2"] = 007,\n}\n');
  assert.equal(renderDebugLua([]), 'return {\n}\n');
});
