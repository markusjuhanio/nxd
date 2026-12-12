// Tests for commands/users/update-all-profiles.ts — exact
// stdout/stderr/exit code via runMain. Each row still gets the same
// output and the loop still continues past a failure — but ANY failure
// now exits 1 (hidden error #6: bash took the LAST profile's status).

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/update-all-profiles.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeCtx,
  makeIo,
  makeRunner,
  profileRunner,
  programPaths,
  seedAcmeCert,
  stderrText,
  stdoutText,
  X509_DATE,
} from '../../helpers.ts';

void test('update-all-profiles re-signs every row in order', async () => {
  const { ctx } = fixtureCtx();
  seedAcmeCert(ctx); // readCertificateEndDate reads a real PEM now
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  // one "profile updated" + "certificate" pair per users.lua row, in
  // file order
  assert.equal(
    stdoutText(out),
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
  // 4 profiles × (smime + install -d + install file); the certificate
  // end date read is in-process now — no x509 spawn
  assert.equal(calls.length, 12);
  assert.equal(
    calls.filter((c) => c.argv[0] === programPaths.install).length,
    8,
  );
  assert.deepEqual(
    calls
      .filter((c) => c.argv[0] === programPaths.install && c.argv[1] === '-d')
      .map((c) => c.argv.at(-1)),
    [
      'p-aaaaaaaaaaaaaaaa',
      'p-bbbbbbbbbbbbbbbb',
      'p-cccccccccccccccc',
      'p-dddddddddddddddd',
    ].map((d) => join(ctx.profileRoot, d)),
  );
  for (const f of [
    'a1x-liisa-default.uuid',
    'a1x-liisa-kids.uuid',
    'a1x-matti-default.uuid',
    'b2y-anna-default.uuid',
  ]) {
    assert.ok(existsSync(join(ctx.profileStateDir, f)), f);
  }
});

void test('update-all-profiles continues past a failure but exits 1', async () => {
  const { ctx } = fixtureCtx();
  seedAcmeCert(ctx);
  const { runner } = makeRunner({
    // matti's dl=p-cccccccccccccccc outdir fails; the loop must
    // continue to anna — but the exit code is 1 now even though the
    // last row succeeded (was: the LAST profile's status — hidden
    // error #6)
    [programPaths.install]: (argv) =>
      argv.at(-1) === join(ctx.profileRoot, 'p-cccccccccccccccc')
        ? { code: 1 }
        : {},
    [programPaths.openssl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  const text = stdoutText(out);
  assert.equal(text.split('profile updated for ').length - 1, 3);
  assert.ok(text.includes('profile updated for kids'));
  assert.ok(text.trimEnd().endsWith(`certificate valid until: ${X509_DATE}`));
  // the failure's error went to stderr, then the summary line
  assert.match(stderrText(err), /install/);
  assert.ok(stderrText(err).endsWith('1 of 4 profiles failed\n'));
  // the uuid writes run before the failing install — matti's uuids persist anyway
  assert.ok(existsSync(join(ctx.profileStateDir, 'a1x-matti-default.uuid')));
});

void test('update-all-profiles missing store → 0, no spawns', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  assert.equal(calls.length, 0);
});

void test('update-all-profiles invalid profile name continues and exits 1', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'p-aaaaaaaaaaaaaaaa',
          profile: 'BAD!',
          sni: 'aaaaaaaaaaaaaaaa.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
        {
          acct: 'a1x',
          dl: 'p-bbbbbbbbbbbbbbbb',
          profile: 'default',
          sni: 'bbbbbbbbbbbbbbbb.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  seedAcmeCert(ctx);
  const { runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stdoutText(out),
    `profile updated for default\ncertificate valid until: ${X509_DATE}\n`,
  );
  assert.equal(stderrText(err), 'invalid name: BAD!\n1 of 2 profiles failed\n');
});
