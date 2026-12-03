// Tests for commands/users/show-profile.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved from the deleted
// tests/core/users/show-profile.test.ts; "profile not found" now goes to
// stderr (core/commands split, approved change). The group line is gone
// since C2-1.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-profile.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { fixtureCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

void test('show-profile', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    [
      'name:      a1x/liisa/kids',
      'DoH URL:   https://bbbbbbbbbbbbbbbb.example.com/dns-query',
      'DoT name:  bbbbbbbbbbbbbbbb.example.com',
      'profile:   https://example.com/p-bbbbbbbbbbbbbbbb/nxd_doh.mobileconfig',
    ].join('\n') + '\n',
  );
});

void test('show-profile errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  // missing profile arg is checked AFTER resolve_user
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(
    stderrText(err),
    'usage: show-profile <account> <user> <profile>\n',
  );
  const { err: err2, io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'nope'], io2), 1);
  // "profile not found" goes to STDERR (was stdout in the bash)
  assert.equal(stderrText(err2), 'profile not found: a1x/liisa/nope\n');
  assert.equal(stdoutText(out2), '');
});
