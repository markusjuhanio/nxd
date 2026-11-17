import assert from 'node:assert/strict';
// tests/commands/exec-bit.test.ts — every commands/**/*.ts is a
// linked command (/usr/local/bin|sbin → file): it must keep the executable
// bit, and so must server/deploy.ts — /usr/local/bin/deploy links straight
// to the deployed copy /opt/nxd/dns/deploy.ts (server/links + a manifest
// file row). deploy.sh synced dns/scripts/ as a dir via
// rsync -rlpc, whose dry-run detection missed attribute-only diffs — a
// mode-only commit looked "in sync" on mini and left check/details/why/live
// at 644 (sudo: command not found). This test fails on the repo side
// instead.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : e.name.endsWith('.ts')
        ? [join(dir, e.name)]
        : [],
  );

void test('all commands/**/*.ts are executable', () => {
  const scripts = walk(join(root, 'commands'));
  assert.ok(scripts.length > 0);
  const bad = scripts.filter((f) => (statSync(f).mode & 0o111) === 0);
  assert.deepEqual(bad, [], 'missing executable bit');
});

void test('server/deploy.ts is executable', () => {
  const f = join(root, 'server/deploy.ts');
  assert.ok((statSync(f).mode & 0o111) !== 0, 'missing executable bit');
});
