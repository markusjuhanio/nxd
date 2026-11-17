// Tests for core/system/safesearch-update.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

import { safesearchUpdate } from '../../../core/system/safesearch-update.ts';
import {
  bin,
  digHandler,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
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
  const { io, out } = makeIo();
  // no safesearch.lua yet → cmp -s fails → write path (safesearch-update.sh:23,28-30)
  assert.equal(await safesearchUpdate(ctx, [], io), 0);
  assert.equal(outText(out), `wrote ${ctx.safesearchLua}\n`);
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
  const { io, out } = makeIo();
  assert.equal(await safesearchUpdate(ctx, [], io), 0);
  assert.equal(outText(out), 'no change\n');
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
  const { io, out } = makeIo();
  // safesearch-update.sh:15-18 — first empty target stops the run
  assert.equal(await safesearchUpdate(ctx, [], io), 1);
  assert.equal(
    outText(out),
    'failed to resolve strict.bing.com, keeping the old file\n',
  );
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), old);
  assert.equal(calls.length, 4); // google A+AAAA, bing A+AAAA — stops at bing
});
