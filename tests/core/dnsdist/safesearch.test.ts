// Tests for core/dnsdist/safesearch.ts — SAFE_TARGETS, the IPRE filter +
// sort -u resolution, the safesearch.lua render and (stage C1) the
// strict read-back parser feeding config.cdb's safe/<target> keys,
// ported from safesearch-update.sh:7-22.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  parseSafeSearchLua,
  renderSafeSearchLua,
  resolveSafeSearchIps,
  SAFE_TARGETS,
} from '../../../core/dnsdist/safesearch.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { digHandler, FakeChild, makeCtx, makeRunner } from '../../helpers.ts';

void test('SAFE_TARGETS file order', () => {
  // safesearch-update.sh:7 — TARGETS order is the file row order
  assert.deepEqual(
    [...SAFE_TARGETS],
    [
      'forcesafesearch.google.com',
      'strict.bing.com',
      'safe.duckduckgo.com',
      'restrict.youtube.com',
    ],
  );
});

void test('renderSafeSearchLua bytes', () => {
  // safesearch-update.sh:10,20,22 — `return {` + `  ["t"] = "ips",` + `}`
  assert.equal(
    renderSafeSearchLua([
      ['forcesafesearch.google.com', ['192.0.2.1', '2001:db8::1']],
      ['strict.bing.com', ['192.0.2.2']],
    ]),
    'return {\n' +
      '  ["forcesafesearch.google.com"] = "192.0.2.1,2001:db8::1",\n' +
      '  ["strict.bing.com"] = "192.0.2.2",\n' +
      '}\n',
  );
});

void test('resolveSafeSearchIps argv, filter, sort, dedupe', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = makeRunner({
    [bin.dig]: digHandler({
      // CNAME-looking names and non-IP lines are filtered (IPRE, :8);
      // '2001:db8::9' in both types dedupes (sort -u, :14)
      'forcesafesearch.google.com A':
        '2001:db8::9\n192.0.2.9\nforcesafesearch.google.com.\nnot-an-ip\n192.0.2.9\n',
      'forcesafesearch.google.com AAAA': '2001:db8::9\n2001:db8::1\n',
    }),
  });
  ctx.runner = runner;
  assert.deepEqual(
    await resolveSafeSearchIps(ctx, 'forcesafesearch.google.com'),
    ['192.0.2.9', '2001:db8::1', '2001:db8::9'],
  );
  // one dig per type, bash argv order (safesearch-update.sh:13)
  assert.deepEqual(calls[0]?.argv, [
    bin.dig,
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

void test('resolveSafeSearchIps non-zero exit keeps stdout', async () => {
  const { ctx } = makeCtx();
  const { runner } = makeRunner({
    // allowFail mirrors the bash `|| true`: exit status masked, stdout used
    [bin.dig]: (argv) => ({
      code: 9,
      stdout: argv.at(-1) === 'A' ? '192.0.2.5\n' : '2001:db8::5\n',
    }),
  });
  ctx.runner = runner;
  assert.deepEqual(await resolveSafeSearchIps(ctx, 'x'), [
    '192.0.2.5',
    '2001:db8::5',
  ]);
});

void test('resolveSafeSearchIps spawn error → empty', async () => {
  const { ctx } = makeCtx();
  ctx.runner = {
    spawn: () => {
      const child = new FakeChild();
      setImmediate(() => child.emit('error', new Error('spawn ENOENT')));
      return child;
    },
  };
  // a rejected run (spawn error) contributes no lines, like bash's masked
  // "command not found" inside the pipeline
  assert.deepEqual(await resolveSafeSearchIps(ctx, 'x'), []);
});

void test('parseSafeSearchLua round-trips the renderer', () => {
  const entries: [string, string[]][] = [
    ['forcesafesearch.google.com', ['192.0.2.1', '2001:db8::1']],
    ['strict.bing.com', ['192.0.2.2']],
    ['restrict.youtube.com', []], // an empty address string parses to []
  ];
  assert.deepEqual(parseSafeSearchLua(renderSafeSearchLua(entries)), entries);
  // no file → no entries (configCdbEntries' readIfExists null)
  assert.deepEqual(parseSafeSearchLua(null), []);
});

void test('parseSafeSearchLua rejects a drifted file', () => {
  const malformed = [
    'garbage\n', // no 'return {' opener
    'return {\n  ["x"] = "1.2.3.4",\n', // no '}' closer
    'return {\n  ["x"] = "1.2.3.4" ,\n}\n', // non-canonical spacing
    'return {\n  ["x"]="1.2.3.4",\n}\n', // missing spaces
    'return {\n  ["x"] = "1.2.3.4",\n}\ntrailing\n', // junk after '}'
  ];
  for (const text of malformed) {
    assert.throws(() => parseSafeSearchLua(text), NxdError);
  }
});
