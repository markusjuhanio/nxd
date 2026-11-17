// Tests for core/profiles/update-all-profiles.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { updateAllProfiles } from '../../../core/profiles/update-all-profiles.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
  profileRunner,
  X509_DATE,
  X509_STDOUT,
} from '../../helpers.ts';

void test('update-all-profiles re-signs every row in order', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await updateAllProfiles(ctx, [], io), 0);
  assert.equal(errText(err), '');
  // one "profile updated" + "certificate" pair per users.lua row, in
  // file order (update-all-profiles.sh:4-5)
  assert.equal(
    outText(out),
    [
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for kids',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      '',
    ].join('\n'),
  );
  // 4 profiles × (smime + install -d + install file + x509)
  assert.equal(calls.length, 16);
  assert.equal(calls.filter((c) => c.argv[0] === bin.install).length, 8);
  assert.deepEqual(
    calls
      .filter((c) => c.argv[0] === bin.install && c.argv[1] === '-d')
      .map((c) => c.argv.at(-1)),
    ['d1', 'd2', 'd3', 'd4'].map((d) => join(ctx.profileRoot, d)),
  );
  for (const f of [
    'a1x_liisa-default.uuid',
    'a1x_liisa-kids.uuid',
    'a1x_matti-default.uuid',
    'b2y_anna-default.uuid',
  ]) {
    assert.ok(existsSync(join(ctx.profileStateDir, f)), f);
  }
});

void test('update-all-profiles continues past a middle failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    // matti's dl=d3 outdir fails; the loop must continue to anna
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.profileRoot, 'd3') ? { code: 1 } : {},
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :4-5 — no set -e: exit status is the LAST profile's (anna succeeds)
  assert.equal(await updateAllProfiles(ctx, [], io), 0);
  const text = outText(out);
  assert.equal(text.split('profile updated for ').length - 1, 3);
  assert.ok(text.includes('profile updated for kids'));
  assert.ok(text.trimEnd().endsWith(`certificate valid until: ${X509_DATE}`));
  // :30-36 runs before the failing install — matti's uuids persist anyway
  assert.ok(existsSync(join(ctx.profileStateDir, 'a1x_matti-default.uuid')));
});

void test('update-all-profiles returns the last profile status', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    // anna is the LAST row → her failure is the exit status
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.profileRoot, 'd4') ? { code: 1 } : {},
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await updateAllProfiles(ctx, [], io), 1);
  assert.equal(outText(out).split('profile updated for ').length - 1, 3);
});

void test('update-all-profiles missing users.lua → 0, no spawns', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await updateAllProfiles(ctx, [], io), 0);
  assert.equal(outText(out), '');
  assert.equal(errText(err), '');
  assert.equal(calls.length, 0);
});
