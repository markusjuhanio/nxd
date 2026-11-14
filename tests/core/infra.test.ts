// Tests for core/config.ts (KEY=VALUE env files), core/fsx.ts (the bash
// [ -f ] / [ -r ] / tolerant-read helpers) and core/cli.ts isMainModule.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { isMainModule } from '../../core/cli.ts';
import { parseEnvFile } from '../../core/config.ts';
import { isFile, isReadableFile, readIfExists } from '../../core/fsx.ts';
import { makeCtx } from '../helpers.ts';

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

void test('fsx helpers', () => {
  const { dir } = makeCtx({ usersLua: 'x\n' });
  const f = join(dir, 'users.lua');
  const missing = join(dir, 'missing');
  assert.equal(isFile(f), true);
  assert.equal(isFile(missing), false);
  assert.equal(isReadableFile(f), true);
  assert.equal(isReadableFile(missing), false);
  assert.equal(readIfExists(f), 'x\n');
  assert.equal(readIfExists(missing), null);
  // a directory is not a regular file ([ -f ] parity)
  assert.equal(isFile(dir), false);
});

void test('isMainModule', () => {
  const argv1 = process.argv[1];
  try {
    process.argv[1] = join(process.cwd(), 'dns/scripts/users/usage.ts');
    assert.equal(
      isMainModule(
        new URL('../../dns/scripts/users/usage.ts', import.meta.url).href,
      ),
      true,
    );
    assert.equal(
      isMainModule(
        new URL('../../dns/scripts/users/show-users.ts', import.meta.url).href,
      ),
      false,
    );
    process.argv[1] = undefined as unknown as string;
    assert.equal(isMainModule(import.meta.url), false);
  } finally {
    process.argv[1] = argv1;
  }
});
