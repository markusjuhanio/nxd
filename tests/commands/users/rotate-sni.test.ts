// Tests for commands/users/rotate-sni.ts — exact stdout/stderr/exit
// code via runMain. The SNI is inside the DoH URL since roadmap 4f, so
// the rotate re-renders the mobileconfig like rotate-download-path.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/rotate-sni.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { getProfileRow } from '../../../core/store/tables/users.ts';
import {
  cpHandler,
  fixtureCtx,
  installHandler,
  LIFE_PROFILES,
  makeIo,
  makeRunner,
  opensslSeq,
  programPaths,
  seedAcmeCert,
  stdoutText,
  X509_DATE,
} from '../../helpers.ts';

void test('rotate-sni swaps sni and re-renders the profile', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedAcmeCert(ctx); // readCertificateEndDate reads a real PEM now
  const { calls, runner } = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.install]: installHandler,
    [programPaths.openssl]: opensslSeq(),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  const db = openStore(ctx.dataDb);
  try {
    assert.match(
      getProfileRow(db, 'a1x', 'liisa', 'kids')?.sni ?? '',
      /^[0-9a-f]{16}\.example\.com$/,
    );
    // the fixture value is itself 16-hex — prove a NEW value was written
    assert.notEqual(
      getProfileRow(db, 'a1x', 'liisa', 'kids')?.sni,
      '2222222222222222.example.com',
    );
    assert.equal(
      getProfileRow(db, 'a1x', 'liisa', 'default')?.sni,
      '1111111111111111.example.com',
    );
  } finally {
    db.close();
  }
  // the SNI is inside the DoH URL → the mobileconfig re-rendered:
  // smime sign + the profile-dir installs ran (the bundle publish's own
  // installs stay under ctx.bundleDir)
  assert.ok(
    calls.some(
      (c) => c.argv[0] === programPaths.openssl && c.argv[1] === 'smime',
    ),
  );
  assert.ok(calls.some((c) => c.argv[0] === programPaths.install));
  assert.equal(
    stdoutText(out),
    'profile updated for kids\n' +
      `certificate valid until: ${X509_DATE}\n` +
      'SNI rotated for a1x/liisa/kids. install the profile again.\n',
  );
});
