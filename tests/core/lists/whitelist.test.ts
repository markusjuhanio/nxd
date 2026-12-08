// Tests for core/lists/whitelist.ts — nxd-whitelist.txt → the global
// allow rules buildUsersCdbEntries merges into every profile's record:
// `||name^` lines become below-rules, bare names exact rules, comment
// and junk lines are skipped, and a missing file or dir yields no
// rules at all.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { readWhitelistRules } from '../../../core/lists/whitelist.ts';
import { makeCtx } from '../../helpers.ts';

void test('||name^ and bare names become allow rules in file order', () => {
  const { ctx } = makeCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '! header\n||nxd.fi^\nbare.example.com\n',
  );
  assert.deepEqual(readWhitelistRules(ctx), [
    { action: 'allow', below: true, name: 'nxd.fi' },
    { action: 'allow', below: false, name: 'bare.example.com' },
  ]);
});

void test('comments, exceptions and junk lines are skipped', () => {
  const { ctx } = makeCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    [
      '! comment',
      '# comment',
      '; comment',
      '[Adblock Plus]',
      '@@||excepted.example.com^',
      'not a domain line at all',
      '',
      '||good.example.com^',
    ].join('\n'),
  );
  assert.deepEqual(readWhitelistRules(ctx), [
    { action: 'allow', below: true, name: 'good.example.com' },
  ]);
});

void test('a missing file yields no rules', () => {
  const { ctx } = makeCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  assert.deepEqual(readWhitelistRules(ctx), []);
});

void test('a missing lists-src dir yields no rules', () => {
  const { ctx } = makeCtx();
  assert.deepEqual(readWhitelistRules(ctx), []);
});
