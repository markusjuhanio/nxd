// Tests for core/checks/files.ts diffSnapshots — the awk -F'\t' compare
// of file-check.sh:25-27 (key = before first tab, value = between first
// and second tab or EOL, last duplicate wins, output | sort).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { diffSnapshots } from '../../../core/checks/files.ts';

void test('diffSnapshots added/changed/removed', () => {
  const base = '/a\th1\n/b\th2\n/c\th3\n';
  const now = '/a\th1\n/b\th2x\n/d\th4\n';
  // 'added d', 'changed b', 'removed c' — sorted like the bash | sort
  assert.deepEqual(diffSnapshots(base, now), [
    'added /d',
    'changed /b',
    'removed /c',
  ]);
});

void test('diffSnapshots tab edges and duplicates', () => {
  // a second tab ends the value early (awk $2 stops at the next FS)
  const base = '/k\tv1\tEXTRA\n';
  const now = '/k\tv1\tDIFFERENT\n';
  assert.deepEqual(diffSnapshots(base, now), []);
  // a line without a tab: key = whole line, value = ''
  assert.deepEqual(diffSnapshots('/x\n', '/x\ty\n'), ['changed /x']);
  // last duplicate wins (awk b[$1]=$2 / n[$1]=$2 overwrite)
  const dup = '/k\told\n/k\tnew\n';
  assert.deepEqual(diffSnapshots(dup, '/k\tnew\n'), []);
  // identical snapshots → no changes
  assert.deepEqual(diffSnapshots(base, base), []);
});
