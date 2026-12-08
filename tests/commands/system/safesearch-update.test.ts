// Tests for commands/system/safesearch-update.ts — the exact
// stdout/stderr/exit through runMain; the dig/row assertions live in
// tests/core/system/safesearch.test.ts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { SafesearchRow } from '../../../core/store/tables/safesearch.ts';

import { main } from '../../../commands/system/safesearch-update.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  digHandler,
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  seedSafesearchRows,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// dig answers per "<target> <type>"; documentation-range IPs only
const SAFE_ANSWERS: Record<string, string> = {
  'forcesafesearch.google.com A': '192.0.2.9\n2001:db8::9\n',
  'forcesafesearch.google.com AAAA': '2001:db8::1\n',
  'restrict.youtube.com A': '192.0.2.20\n',
  'restrict.youtube.com AAAA': '2001:db8::20\n',
  'safe.duckduckgo.com A': '192.0.2.11\n192.0.2.10\n',
  'safe.duckduckgo.com AAAA': '2001:db8::10\n',
  'strict.bing.com A': '192.0.2.2\n',
  'strict.bing.com AAAA': '',
};

// SAFE_ANSWERS resolved and sorted per target — the stored rows
const SAFE_ROWS: SafesearchRow[] = [
  {
    ips: '192.0.2.9,2001:db8::1,2001:db8::9',
    target: 'forcesafesearch.google.com',
  },
  { ips: '192.0.2.20,2001:db8::20', target: 'restrict.youtube.com' },
  { ips: '192.0.2.10,192.0.2.11,2001:db8::10', target: 'safe.duckduckgo.com' },
  { ips: '192.0.2.2', target: 'strict.bing.com' },
];

void test('safesearch-update writes on change, exit 0', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx); // the store exists; the safesearch table is empty
  const { runner } = makeRunner({
    [programPaths.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'updated\n');
  assert.equal(stderrText(err), '');
  // D1 — the run is recorded under admin-audit/jobs/
  assert.match(
    readFileSync(join(ctx.adminAuditDir, 'jobs', 'safesearch-update'), 'utf8'),
    /^OK=\d+\n/m,
  );
});

void test('safesearch-update no change, exit 0', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx);
  seedSafesearchRows(ctx, SAFE_ROWS);
  const { runner } = makeRunner({
    [programPaths.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'no change\n');
  assert.equal(stderrText(err), '');
});

void test('safesearch-update resolve failure prints to stderr, exit 1', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx);
  seedSafesearchRows(ctx, SAFE_ROWS);
  const answers = { ...SAFE_ANSWERS };
  delete answers['strict.bing.com A'];
  delete answers['strict.bing.com AAAA'];
  const { runner } = makeRunner({
    [programPaths.dig]: digHandler(answers),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  // the failure line moved stdout → stderr with the core/commands split
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'failed to resolve strict.bing.com, keeping the old addresses\n',
  );
  assert.equal(stdoutText(out), '');
  // a failed run records ERR + the failure's first line as MSG
  assert.match(
    readFileSync(join(ctx.adminAuditDir, 'jobs', 'safesearch-update'), 'utf8'),
    /^ERR=\d+\nMSG=failed to resolve strict\.bing\.com/m,
  );
});
