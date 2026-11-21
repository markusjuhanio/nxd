// Tests for core/system/safesearch-update.ts — safesearchUpdate returns
// { changed } and throws NxdError on a failed resolve; the wrote/no
// change lines are pinned in tests/commands/system/safesearch-update.test.ts.

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

import { currentBundleVersion } from '../../../core/cdb/bundle.ts';
import { cdbLookup, openCdb } from '../../../core/cdb/read.ts';
import { SAFE_TARGETS } from '../../../core/dnsdist/safesearch.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { safesearchUpdate } from '../../../core/system/safesearch-update.ts';
import {
  bin,
  digHandler,
  makeCtx,
  makeRunner,
  seedStore,
} from '../../helpers.ts';

// dig answers per "<target> <type>"; documentation-range IPs only
const SAFE_ANSWERS: Record<string, string> = {
  'forcesafesearch.google.com A': '192.0.2.9\n2001:db8::9\n',
  'forcesafesearch.google.com AAAA': '2001:db8::1\n',
  'restrict.youtube.com A': '192.0.2.20\n',
  'restrict.youtube.com AAAA': '2001:db8::20\n',
  'safe.duckduckgo.com A': '192.0.2.11\n192.0.2.10\n', // unsorted on purpose
  'safe.duckduckgo.com AAAA': '2001:db8::10\n',
  'strict.bing.com A': '192.0.2.2\n',
  'strict.bing.com AAAA': '',
};

// safesearch-update.sh:10-22 render of SAFE_ANSWERS (IPs sorted per target)
const SAFE_CONTENT =
  'return {\n' +
  '  ["forcesafesearch.google.com"] = "192.0.2.9,2001:db8::1,2001:db8::9",\n' +
  '  ["strict.bing.com"] = "192.0.2.2",\n' +
  '  ["safe.duckduckgo.com"] = "192.0.2.10,192.0.2.11,2001:db8::10",\n' +
  '  ["restrict.youtube.com"] = "192.0.2.20,2001:db8::20",\n' +
  '}\n';

void test('safesearch-update writes on change', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  // no safesearch.lua yet → cmp -s fails → write path (safesearch-update.sh:23,28-30)
  assert.deepEqual(await safesearchUpdate(ctx), { changed: true });
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), SAFE_CONTENT);
  assert.equal(statSync(ctx.safesearchLua).mode & 0o777, 0o644);
  assert.equal(calls.length, 8); // 4 targets × A+AAAA
});

void test('safesearch-update no change', async () => {
  const { ctx } = makeCtx({ safesearchLua: SAFE_CONTENT });
  const { runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  assert.deepEqual(await safesearchUpdate(ctx), { changed: false });
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), SAFE_CONTENT);
});

void test('safesearch-update resolve failure keeps old file', async () => {
  const old = 'return {\n  ["old"] = "192.0.2.1",\n}\n';
  const { ctx } = makeCtx({ safesearchLua: old });
  const answers = { ...SAFE_ANSWERS };
  delete answers['strict.bing.com A'];
  delete answers['strict.bing.com AAAA'];
  const { calls, runner } = makeRunner({
    [bin.dig]: digHandler(answers),
  });
  ctx.runner = runner;
  // safesearch-update.sh:15-18 — first empty target stops the run
  await assert.rejects(safesearchUpdate(ctx), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(
      e.message,
      'failed to resolve strict.bing.com, keeping the old file',
    );
    return true;
  });
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), old);
  assert.equal(calls.length, 4); // google A+AAAA, bing A+AAAA — stops at bing
});

void test('safesearch-update republishes config.cdb with a store', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx);
  const { runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  assert.deepEqual(await safesearchUpdate(ctx), { changed: true });
  const version = currentBundleVersion(ctx);
  assert.notEqual(version, null);
  // the published bundle carries the new safe/<target> keys
  const cdb = openCdb(readFileSync(`${ctx.bundleDir}/v${version}/config.cdb`));
  assert.equal(
    cdbLookup(cdb, Buffer.from(`safe/${SAFE_TARGETS[0]}`))?.toString('utf8'),
    '192.0.2.9,2001:db8::1,2001:db8::9',
  );
});

void test('safesearch-update no-change keeps the bundle', async () => {
  const { ctx } = makeCtx({ safesearchLua: SAFE_CONTENT });
  seedStore(ctx);
  const { runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  assert.deepEqual(await safesearchUpdate(ctx), { changed: false });
  assert.equal(currentBundleVersion(ctx), null);
});
