// Tests for core/system/safesearch.ts — updateSafeSearchAddresses returns
// { changed }, writes the resolved addresses to the store's safesearch
// table (republishing the bundle via writeStore), and throws NxdError
// on a missing store or a failed resolve; the updated/no change lines
// are pinned in tests/commands/system/safesearch-update.test.ts.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { SafesearchRow } from '../../../core/store/tables/safesearch.ts';

import { readCurrentBundleVersion } from '../../../core/cdb/bundle.ts';
import { lookupCdbValue, parseCdbImage } from '../../../core/cdb/read.ts';
import { SAFE_SEARCH_TARGETS } from '../../../core/dnsdist/safesearch.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { readStore } from '../../../core/store/db.ts';
import { listSafesearchRows } from '../../../core/store/tables/safesearch.ts';
import { updateSafeSearchAddresses } from '../../../core/system/safesearch.ts';
import {
  digHandler,
  makeCtx,
  makeRunner,
  programPaths,
  seedSafesearchRows,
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

// SAFE_ANSWERS resolved and sorted per target — the rows
// updateSafeSearchAddresses writes (listed in the table's ORDER BY target)
const SAFE_ROWS: SafesearchRow[] = [
  {
    ips: '192.0.2.9,2001:db8::1,2001:db8::9',
    target: 'forcesafesearch.google.com',
  },
  { ips: '192.0.2.20,2001:db8::20', target: 'restrict.youtube.com' },
  { ips: '192.0.2.10,192.0.2.11,2001:db8::10', target: 'safe.duckduckgo.com' },
  { ips: '192.0.2.2', target: 'strict.bing.com' },
];

void test('safesearch-update writes on change', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx); // the store exists; the safesearch table is empty
  const { calls, runner } = makeRunner({
    [programPaths.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await updateSafeSearchAddresses(ctx), { changed: true });
  assert.deepEqual(readStore(ctx.dataDb, listSafesearchRows), SAFE_ROWS);
  // 4 targets × A+AAAA (the bundle publish's install/cp calls ride along)
  assert.equal(calls.filter((c) => c.argv[0] === programPaths.dig).length, 8);
  // writeStore republished the bundle — the safe/<target> keys are in
  // the new config.cdb, values verbatim from the table
  const version = readCurrentBundleVersion(ctx);
  assert.notEqual(version, null);
  const cdb = parseCdbImage(
    readFileSync(`${ctx.bundleDir}/v${version}/config.cdb`),
  );
  assert.equal(
    lookupCdbValue(
      cdb,
      Buffer.from(`safe/${SAFE_SEARCH_TARGETS[0]}`),
    )?.toString('utf8'),
    '192.0.2.9,2001:db8::1,2001:db8::9',
  );
});

void test('safesearch-update no change', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx);
  seedSafesearchRows(ctx, SAFE_ROWS);
  const { runner } = makeRunner({
    [programPaths.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await updateSafeSearchAddresses(ctx), { changed: false });
  assert.deepEqual(readStore(ctx.dataDb, listSafesearchRows), SAFE_ROWS);
  // identical addresses → no write, no new bundle version
  assert.equal(readCurrentBundleVersion(ctx), null);
});

void test('safesearch-update resolve failure keeps the stored rows', async () => {
  const { ctx } = makeCtx();
  seedStore(ctx);
  seedSafesearchRows(ctx, SAFE_ROWS);
  const answers = { ...SAFE_ANSWERS };
  delete answers['strict.bing.com A'];
  delete answers['strict.bing.com AAAA'];
  const { calls, runner } = makeRunner({
    [programPaths.dig]: digHandler(answers),
  });
  ctx.dependencies.runner = runner;
  // first empty target stops the run
  await assert.rejects(updateSafeSearchAddresses(ctx), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(
      e.message,
      'failed to resolve strict.bing.com, keeping the old addresses',
    );
    return true;
  });
  assert.deepEqual(readStore(ctx.dataDb, listSafesearchRows), SAFE_ROWS);
  assert.equal(calls.length, 4); // google A+AAAA, bing A+AAAA — stops at bing
});

void test('safesearch-update refuses a missing store without creating it', async () => {
  const { ctx } = makeCtx(); // dataDb path does not exist
  const { runner } = makeRunner({
    [programPaths.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(updateSafeSearchAddresses(ctx), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'not-found');
    assert.equal(e.message, `data store missing: ${ctx.dataDb}`);
    return true;
  });
  // openStore would have created an empty database — the guard runs first
  assert.equal(existsSync(ctx.dataDb), false);
});
