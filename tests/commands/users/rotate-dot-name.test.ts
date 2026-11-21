// Tests for commands/users/rotate-dot-name.ts — exact stdout/stderr/exit
// code via runMain. No update-profile call: the DoT name is not in the
// mobileconfig.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/rotate-dot-name.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { getProfileRow, openStore } from '../../../core/store/db.ts';
import {
  bin,
  cpHandler,
  fixtureCtx,
  LIFE_PROFILES,
  makeIo,
  makeRunner,
  nonBundleInstalls,
  opensslSeq,
  outText,
} from '../../helpers.ts';

void test('rotate-dot-name swaps sni without update-profile', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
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
      'old1.example.com',
    );
  } finally {
    db.close();
  }
  // no update-profile → no profile-file install/smime/x509 calls —
  // the A4 bundle publish does its own installs under ctx.bundleDir
  assert.equal(nonBundleInstalls(calls, ctx).length, 0);
  assert.ok(!calls.some((c) => c.argv[1] === 'smime' || c.argv[1] === 'x509'));
  assert.equal(
    outText(out),
    'DoT name rotated for a1x_liisa/kids. show it with: show-profile a1x_liisa kids\n',
  );
});
