// Tests for core/runtime/config.ts — KEY=VALUE env files.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseEnvFile, sedValues } from '../../../core/runtime/config.ts';

void test('sedValues — every KEY= remainder, newline-joined like $( )', () => {
  const text = 'TS=1\nUPD=a b\nTS=2\nOTHER=x\n';
  // sed -n 's/^TS=//p': both matches joined; trailing newlines stripped
  assert.equal(sedValues(text, 'TS'), '1\n2');
  assert.equal(sedValues(text, 'UPD'), 'a b');
  assert.equal(sedValues(text, 'MISSING'), '');
  // value keeps everything after the first '=' like sed's (.*)
  assert.equal(sedValues('K=a=b\n', 'K'), 'a=b');
});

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
