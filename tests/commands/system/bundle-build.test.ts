// Tests for commands/system/bundle-build.ts — the manual rebuild:
// per-file lines, `bundle: v<n>`/`unchanged`, exit 0, missing-store
// refusal.

import assert from 'node:assert/strict';
import { readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/bundle-build.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('first build publishes v1; a repeat is unchanged', async () => {
  const { ctx } = fixtureCtx(); // seeded store, empty lists table
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  // stage C1: users.cdb is 4 profiles × 2 keys (sni + u/ alias — the
  // path key is gone since roadmap 4f); config.cdb is `ip` +
  // `dbg/a1x_liisa` + `statkeys` (the fixture's safesearch table is
  // empty → no `safe/` keys)
  assert.equal(
    stdoutText(out),
    'blocklist.cdb: 0 names (0 files, 0 missing, 0 skipped)\n' +
      'users.cdb: 8 keys\nconfig.cdb: 3 keys\nbundle: v1\n',
  );
  assert.equal(readlinkSync(join(ctx.bundleDir, 'current')), 'v1');
  // identical inputs — no new version
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io2), 0);
  assert.equal(
    stdoutText(out2),
    'blocklist.cdb: 0 names (0 files, 0 missing, 0 skipped)\n' +
      'users.cdb: 8 keys\nconfig.cdb: 3 keys\nbundle: unchanged\n',
  );
});

void test('a missing store is refused — openStore would create it', async () => {
  const { ctx } = makeCtx(); // dataDb path does not exist
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), `data store missing: ${ctx.dataDb}\n`);
});
