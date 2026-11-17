// Tests for core/system/update-check.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkUpdates } from '../../../core/system/update-check.ts';
import {
  bin,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('update-check', async () => {
  const { ctx } = makeCtx({}, NOW);
  writeFileSync(
    ctx.piholeVersions,
    'CORE_VERSION=5.15.1\nGITHUB_CORE_VERSION=5.15.2\n' +
      'WEB_VERSION=6.1\nGITHUB_WEB_VERSION=6.1\n' +
      'FTL_VERSION=6.4\n',
  );
  const { calls, runner } = makeRunner({
    [bin.caddy]: () => ({ stdout: 'v2.11.9 h1:abc123\n' }),
  });
  ctx.runner = runner;
  const fakeFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v2.11.10' }),
      ok: true,
    });
  const { io } = makeIo();
  assert.equal(await checkUpdates(ctx, io, fakeFetch), 0);
  assert.deepEqual(calls[0]?.argv, [bin.caddy, 'version']);
  // update-check.sh:20 — TS/UPD/ERR lines, space-joined lists
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n` +
      'UPD=caddy v2.11.9->v2.11.10 pihole-core 5.15.1->5.15.2\n' +
      'ERR=pihole-ftl\n',
  );
});

void test('update-check failures → ERR', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.caddy]: () => ({ code: 1, stderr: 'boom\n' }),
  });
  ctx.runner = runner;
  // no piholeVersions file; GitHub returns HTTP error (curl -f parity)
  const badFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({}),
      ok: false,
    });
  const { io } = makeIo();
  assert.equal(await checkUpdates(ctx, io, badFetch), 0);
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=\nERR=caddy pihole-core pihole-web pihole-ftl\n`,
  );
});
