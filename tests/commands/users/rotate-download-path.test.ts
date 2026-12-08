// Tests for commands/users/rotate-download-path.ts — exact
// stdout/stderr/exit code via runMain. The new dl is node:crypto
// randomBytes; the old /srv/profile/<dl> dir is removed, no dnsdist
// check runs.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/rotate-download-path.ts';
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

void test('rotate-download-path swaps dl and removes old dir', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedAcmeCert(ctx); // readCertificateEndDate reads a real PEM now
  const { calls, runner } = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.install]: installHandler,
    [programPaths.openssl]: opensslSeq(),
  });
  ctx.dependencies.runner = runner;
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  const db = openStore(ctx.dataDb);
  try {
    assert.match(
      getProfileRow(db, 'a1x', 'liisa', 'kids')?.dl ?? '',
      /^p-[0-9a-f]{16}$/,
    );
    // the fixture value is itself 16-hex — prove a NEW value was written
    assert.notEqual(
      getProfileRow(db, 'a1x', 'liisa', 'kids')?.dl,
      'p-2222222222222222',
    );
    assert.equal(
      getProfileRow(db, 'a1x', 'liisa', 'default')?.dl,
      'p-1111111111111111',
    );
  } finally {
    db.close();
  }
  // old download dir removed, NO dnsdist check was run
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.ok(!calls.some((c) => c.argv[0] === programPaths.dnsdist));
  assert.equal(
    stdoutText(out),
    'profile updated for kids\n' +
      `certificate valid until: ${X509_DATE}\n` +
      'download path rotated for a1x/liisa/kids. old link is dead.\n',
  );
});
