// Tests for core/system/updates.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  readUpdateCheckStatus,
  refreshUpdateStatus,
} from '../../../core/system/updates.ts';
import {
  FIXTURE_NOW,
  makeCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('update-check', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [programPaths.caddy]: () => ({ stdout: 'v2.11.9 h1:abc123\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v2.11.10' }),
      ok: true,
    });
  await refreshUpdateStatus(ctx);
  assert.deepEqual(calls[0]?.argv, [programPaths.caddy, 'version']);
  // TS/UPD/ERR lines, space-joined lists
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=caddy v2.11.9->v2.11.10\nERR=\n`,
  );
});

void test('update-check failures → ERR', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.caddy]: () => ({ code: 1, stderr: 'boom\n' }),
  });
  ctx.dependencies.runner = runner;
  // GitHub returns HTTP error (curl -f parity)
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({}),
      ok: false,
    });
  await refreshUpdateStatus(ctx);
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=\nERR=caddy\n`,
  );
});

// a tag_name that is not a release-tag shape reads as '' → ERR —
// the value would land verbatim in the status file check reads
void test('update-check bad tag_name → ERR', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.caddy]: () => ({ stdout: 'v2.11.9 h1:abc123\n' }),
  });
  ctx.dependencies.runner = runner;
  for (const tag of ['v2.11.10 <script>', 'not a tag', 'x.y.z']) {
    ctx.dependencies.updateFetch = () =>
      Promise.resolve({
        json: () => Promise.resolve({ tag_name: tag }),
        ok: true,
      });
    await refreshUpdateStatus(ctx);
    assert.equal(
      readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
      `TS=${Math.floor(NOW / 1000)}\nUPD=\nERR=caddy\n`,
    );
  }
  // a good tag still works
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v2.11.10' }),
      ok: true,
    });
  await refreshUpdateStatus(ctx);
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=caddy v2.11.9->v2.11.10\nERR=\n`,
  );
});

void test('readUpdateCheckStatus reads the status snapshot', () => {
  const { ctx } = makeCtx({}, NOW);
  assert.equal(readUpdateCheckStatus(ctx), null); // missing file
  mkdirSync(ctx.nxdUpdatesDir, { recursive: true });
  writeFileSync(
    join(ctx.nxdUpdatesDir, 'status'),
    'TS=123\nUPD=none\nERR=\nTS=ignored?\n',
  );
  const us = readUpdateCheckStatus(ctx);
  // multi TS → '123\nignored?' is a bash arithmetic syntax error → ts null
  assert.deepEqual(us, { err: '', ts: null, upd: 'none' });
  writeFileSync(join(ctx.nxdUpdatesDir, 'status'), 'TS=999\nUPD=a\nERR=b\n');
  assert.deepEqual(readUpdateCheckStatus(ctx), { err: 'b', ts: 999, upd: 'a' });
});
