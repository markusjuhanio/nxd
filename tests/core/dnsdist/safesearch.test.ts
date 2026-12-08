// Tests for core/dnsdist/safesearch.ts — SAFE_SEARCH_TARGETS and the IPRE
// filter + sort -u resolution, ported from safesearch-update.
// The render/parse pair is gone since roadmap 4d D2 — the resolved
// addresses live in the store's safesearch table.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  resolveSafeSearchAddresses,
  SAFE_SEARCH_TARGETS,
} from '../../../core/dnsdist/safesearch.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import { digHandler, FakeChild, makeCtx, makeRunner } from '../../helpers.ts';

void test('SAFE_SEARCH_TARGETS file order', () => {
  // TARGETS order is the file row order
  assert.deepEqual(
    [...SAFE_SEARCH_TARGETS],
    [
      'forcesafesearch.google.com',
      'strict.bing.com',
      'safe.duckduckgo.com',
      'restrict.youtube.com',
    ],
  );
});

void test('resolveSafeSearchAddresses argv, filter, sort, dedupe', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = makeRunner({
    [programPaths.dig]: digHandler({
      // CNAME-looking names and non-IP lines are filtered (IPRE)
      // '2001:db8::9' in both types dedupes (sort -u)
      'forcesafesearch.google.com A':
        '2001:db8::9\n192.0.2.9\nforcesafesearch.google.com.\nnot-an-ip\n192.0.2.9\n',
      'forcesafesearch.google.com AAAA': '2001:db8::9\n2001:db8::1\n',
    }),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(
    await resolveSafeSearchAddresses(ctx, 'forcesafesearch.google.com'),
    ['192.0.2.9', '2001:db8::1', '2001:db8::9'],
  );
  // one dig per type, bash argv order
  assert.deepEqual(calls[0]?.argv, [
    programPaths.dig,
    '+short',
    '+time=3',
    '+tries=2',
    '-p',
    '5335',
    '@127.0.0.1',
    'forcesafesearch.google.com',
    'A',
  ]);
  assert.equal(calls[1]?.argv.at(-1), 'AAAA');
  assert.equal(calls.length, 2);
});

void test('resolveSafeSearchAddresses non-zero exit keeps stdout', async () => {
  const { ctx } = makeCtx();
  const { runner } = makeRunner({
    // allowFail mirrors the bash `|| true`: exit status masked, stdout used
    [programPaths.dig]: (argv) => ({
      code: 9,
      stdout: argv.at(-1) === 'A' ? '192.0.2.5\n' : '2001:db8::5\n',
    }),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await resolveSafeSearchAddresses(ctx, 'x'), [
    '192.0.2.5',
    '2001:db8::5',
  ]);
});

void test('resolveSafeSearchAddresses spawn error → empty', async () => {
  const { ctx } = makeCtx();
  ctx.dependencies.runner = {
    spawn: () => {
      const child = new FakeChild();
      setImmediate(() => child.emit('error', new Error('spawn ENOENT')));
      return child;
    },
  };
  // a rejected run (spawn error) contributes no lines, like bash's masked
  // "command not found" inside the pipeline
  assert.deepEqual(await resolveSafeSearchAddresses(ctx, 'x'), []);
});
