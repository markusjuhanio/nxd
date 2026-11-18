// Tests for commands/users/show-profile.ts — exact stdout/stderr/exit
// code via runMain. The text checks moved from the deleted
// tests/core/users/show-profile.test.ts; "profile not found" now goes to
// stderr (core/commands split, approved change).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-profile.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  piholeHandler,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('show-profile', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.2': 'Kids,Samsung' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'name:      a1x_liisa/kids',
      'DoH URL:   https://example.com/p2',
      'DoT name:  s2.example.com',
      'profile:   https://example.com/d2/nxd_doh.mobileconfig',
      'ECS:       10.200.1.2/32',
      'group:     Kids,Samsung',
    ].join('\n') + '\n',
  );
});

void test('show-profile errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  // missing profile arg is checked AFTER resolve_user (show-profile.sh:9)
  assert.equal(await runMain(main, ctx, ['liisa'], io), 1);
  assert.equal(errText(err), 'usage: show-profile <user> <profile>\n');
  const { err: err2, io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'nope'], io2), 1);
  // "profile not found" goes to STDERR (was stdout in the bash)
  assert.equal(errText(err2), 'profile not found: a1x_liisa/nope\n');
  assert.equal(outText(out2), '');
});
