// Tests for core/runtime/config.ts — KEY=VALUE env files.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseEnvFile } from '../../../core/runtime/config.ts';

void test('parseEnvFile', () => {
  const env = parseEnvFile(
    [
      'DOMAIN=example.com',
      'export OTHER= x ', // export prefix + surrounding spaces
      'QUOTED="a b"', // quoted value keeps inner space
      "SQUOTED='c d'",
      'COMMENTED=1 # trailing comment',
      '# full comment',
      'not an assignment',
      'EMPTY=',
    ].join('\n'),
  );
  assert.equal(env.DOMAIN, 'example.com');
  assert.equal(env.OTHER, 'x');
  assert.equal(env.QUOTED, 'a b');
  assert.equal(env.SQUOTED, 'c d');
  assert.equal(env.COMMENTED, '1');
  assert.equal(env.EMPTY, '');
  assert.equal(env['not an assignment'], undefined);
  assert.equal(parseEnvFile('').DOMAIN, undefined);
});
