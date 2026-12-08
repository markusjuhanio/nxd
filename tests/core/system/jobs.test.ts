// Tests for core/system/jobs.ts — the jobs/<name> record writes
// (exit 0 / nonzero / throw + the read-merge keep) and readJobStates'
// never/stale/fail/ok classification incl. the derived bundle entry.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { readJobStates, runJob } from '../../../core/system/jobs.ts';
import { FIXTURE_NOW, makeCtx } from '../../helpers.ts';

const NOW = FIXTURE_NOW;
const NOW_SEC = Math.floor(NOW / 1000);

const jobFile = (ctx: ServerContext, name: string): string =>
  join(ctx.adminAuditDir, 'jobs', name);

void test('runJob exit 0 → OK record, jobs dir created', async () => {
  const { ctx } = makeCtx({}, NOW);
  assert.equal(await runJob(ctx, 'public-stats', () => 0), 0);
  assert.equal(
    readFileSync(jobFile(ctx, 'public-stats'), 'utf8'),
    `OK=${NOW_SEC}\nERR=\nMSG=\n`,
  );
});

void test('runJob nonzero → ERR + MSG=exit <code>, exit code through', async () => {
  const { ctx } = makeCtx({}, NOW);
  assert.equal(await runJob(ctx, 'public-stats', () => 3), 3);
  assert.equal(
    readFileSync(jobFile(ctx, 'public-stats'), 'utf8'),
    `OK=\nERR=${NOW_SEC}\nMSG=exit 3\n`,
  );
});

void test('runJob throw → ERR + MSG first line <=100 chars, rethrown', async () => {
  const { ctx } = makeCtx({}, NOW);
  const long = `${'y'.repeat(150)}\nsecond line`;
  await assert.rejects(
    runJob(ctx, 'trim-stats', () => Promise.reject(new Error(long))),
  );
  assert.equal(
    readFileSync(jobFile(ctx, 'trim-stats'), 'utf8'),
    `OK=\nERR=${NOW_SEC}\nMSG=${'y'.repeat(100)}\n`,
  );
});

// the merge keeps the untouched side: a success preserves the last
// ERR/MSG, a failure preserves the last OK (proven with foreign
// timestamps — NOW_SEC differs from both)
void test('runJob merges: success keeps ERR/MSG, failure keeps OK', async () => {
  const { ctx } = makeCtx({}, NOW);
  const f = jobFile(ctx, 'trim-stats');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, 'OK=100\nERR=200\nMSG=old failure\n');
  assert.equal(await runJob(ctx, 'trim-stats', () => 0), 0);
  assert.equal(
    readFileSync(f, 'utf8'),
    `OK=${NOW_SEC}\nERR=200\nMSG=old failure\n`,
  );
  writeFileSync(f, 'OK=100\nERR=200\nMSG=old failure\n');
  assert.equal(await runJob(ctx, 'trim-stats', () => 2), 2);
  assert.equal(readFileSync(f, 'utf8'), `OK=100\nERR=${NOW_SEC}\nMSG=exit 2\n`);
});

// fixture text follows the writer's real output (pinned by the runJob
// tests above): OK=/ERR=/MSG= one key per line
void test('readJobStates never/stale/fail/ok + the derived bundle entry', () => {
  const { ctx } = makeCtx({}, NOW);
  const dir = join(ctx.adminAuditDir, 'jobs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'public-stats'),
    `OK=${NOW_SEC - 3600}\nERR=\nMSG=\n`,
  );
  writeFileSync(join(dir, 'safesearch-update'), `OK=${NOW_SEC}\nERR=\nMSG=\n`);
  writeFileSync(
    join(dir, 'lists-update'),
    `OK=${NOW_SEC - 100}\nERR=${NOW_SEC}\nMSG=exit 1\n`,
  );
  // trim-stats file absent → 'never'
  assert.deepEqual(readJobStates(ctx, NOW_SEC, { current: 3, loaded: 3 }), [
    { msg: '', name: 'public-stats', state: 'stale' },
    { msg: '', name: 'scan-worker', state: 'never' },
    { msg: '', name: 'scan-discover', state: 'never' },
    { msg: '', name: 'safesearch-update', state: 'ok' },
    { msg: 'exit 1', name: 'lists-update', state: 'fail' },
    { msg: '', name: 'trim-stats', state: 'never' },
    { msg: '', name: 'bundle', state: 'ok' },
  ]);
  // a stale ERR still counts as running — only 'stale' on max(OK,ERR)
  writeFileSync(
    join(dir, 'trim-stats'),
    `OK=${NOW_SEC - 40 * 3600}\nERR=${NOW_SEC - 3600}\nMSG=exit 1\n`,
  );
  const t = readJobStates(ctx, NOW_SEC, { current: 3, loaded: 2 });
  assert.deepEqual(t.at(-2), {
    msg: 'exit 1',
    name: 'trim-stats',
    state: 'fail',
  });
  // the bundle entry follows the drift pair only
  assert.equal(t.at(-1)?.state, 'fail');
  writeFileSync(join(dir, 'public-stats'), 'garbage\n');
  const g = readJobStates(ctx, NOW_SEC, { current: 3, loaded: 3 });
  assert.deepEqual(g[0], { msg: '', name: 'public-stats', state: 'stale' });
});
