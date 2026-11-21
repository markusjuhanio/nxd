// Tests for core/system/update-check.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkUpdates } from '../../../core/system/update-check.ts';
import { bin, FIXTURE_NOW, makeCtx, makeRunner } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('update-check', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.caddy]: () => ({ stdout: 'v2.11.9 h1:abc123\n' }),
  });
  ctx.runner = runner;
  ctx.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v2.11.10' }),
      ok: true,
    });
  assert.equal(await checkUpdates(ctx), 0);
  assert.deepEqual(calls[0]?.argv, [bin.caddy, 'version']);
  // update-check.sh:20 — TS/UPD/ERR lines, space-joined lists
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=caddy v2.11.9->v2.11.10\nERR=\n`,
  );
});

void test('update-check failures → ERR', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.caddy]: () => ({ code: 1, stderr: 'boom\n' }),
  });
  ctx.runner = runner;
  // GitHub returns HTTP error (curl -f parity)
  ctx.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({}),
      ok: false,
    });
  assert.equal(await checkUpdates(ctx), 0);
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=\nERR=caddy\n`,
  );
});
