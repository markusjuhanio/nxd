// Tests for core/users/rotate-download-path.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { rotateDownloadPath } from '../../../core/users/rotate-download-path.ts';
import {
  bin,
  cpHandler,
  fixtureCtx,
  LIFE_USERS,
  makeIo,
  makeRunner,
  opensslSeq,
  outText,
} from '../../helpers.ts';

void test('rotate-download-path swaps dl and removes old dir', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  const { io, out } = makeIo();
  assert.equal(await rotateDownloadPath(ctx, ['liisa', 'kids'], io), 0);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('dl="p-0123456789abcdef"'));
  assert.ok(usersLua.includes('dl="p-1111111111111111"'));
  // old download dir removed, .bak gone, NO dnsdist check was run
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.equal(
    outText(out),
    'profile updated for kids\n' +
      'certificate valid until: Nov  3 12:00:00 2026 GMT\n' +
      'download path rotated for a1x_liisa/kids. old link is dead.\n',
  );
});
