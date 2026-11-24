// Tests for commands/users/rotate-dot-name.ts — exact stdout/stderr/exit
// code via runMain. The SNI is inside the DoH URL since roadmap 4f, so
// the rotate re-renders the mobileconfig like rotate-download-path.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/rotate-dot-name.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { getProfileRow, openStore } from '../../../core/store/db.ts';
import {
  bin,
  cpHandler,
  fixtureCtx,
  installHandler,
  LIFE_PROFILES,
  makeIo,
  makeRunner,
  opensslSeq,
  seedAcmeCert,
  stdoutText,
  X509_DATE,
} from '../../helpers.ts';

void test('rotate-dot-name swaps sni and re-renders the profile', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedAcmeCert(ctx); // certEnddate reads a real PEM now
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  const db = openStore(ctx.dataDb);
  try {
    assert.match(
      getProfileRow(db, 'a1x_liisa', 'kids')?.sni ?? '',
      /^[0-9a-f]{16}\.example\.com$/,
    );
    assert.equal(
      getProfileRow(db, 'a1x_liisa', 'default')?.sni,
      '1111111111111111.example.com',
    );
  } finally {
    db.close();
  }
  // the SNI is inside the DoH URL → the mobileconfig re-rendered:
  // smime sign + the profile-dir installs ran (the bundle publish's own
  // installs stay under ctx.bundleDir)
  assert.ok(
    calls.some((c) => c.argv[0] === bin.openssl && c.argv[1] === 'smime'),
  );
  assert.ok(calls.some((c) => c.argv[0] === bin.install));
  assert.equal(
    stdoutText(out),
    'profile updated for kids\n' +
      `certificate valid until: ${X509_DATE}\n` +
      'DoT name rotated for a1x_liisa/kids. install the profile again.\n',
  );
});
