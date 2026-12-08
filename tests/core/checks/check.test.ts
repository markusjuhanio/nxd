// Tests for core/checks/check.ts — getCheck's typed data on a degraded
// run (the report layout lives in tests/commands/checks/check-all.test.ts).

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { getCheck } from '../../../core/checks/check.ts';
import {
  markDiscoverySeen,
  scanQueueDbPath,
} from '../../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../../core/scamwatch/status.ts';
import {
  insertOrUpdateScanEntryRow,
  replaceListSourceRows,
  updateListSourceStatus,
} from '../../../core/store/catalog.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  dropStore,
  FIXTURE_NOW,
  fixtureCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('getCheck degraded run → typed data', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const d = await getCheck(ctx);
  // the four services all down under the empty catch-all
  assert.deepEqual(d.servicesDown, ['caddy', 'dnsdist', 'unbound', 'api']);
  assert.ok(d.warn.includes('services'));
  // no cert files → 'cert' + 'dot-cert'; empty meminfo/journal paths ok
  assert.ok(d.warn.includes('cert'));
  assert.ok(d.warn.includes('dot-cert'));
  // the fixture lua counts: 3 users, 4 profile rows, 2 accounts
  assert.deepEqual(d.counts, { accounts: 2, profiles: 4, users: 3 });
  // no baseline → no-baseline result, 'files' warn
  assert.equal(d.files.kind, 'no-baseline');
  assert.ok(d.warn.includes('files'));
  // the missing update snapshot was refreshed through ctx.dependencies.updateFetch
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  const text = readFileSync(statusFile, 'utf8');
  assert.match(text, /^TS=\d+/m);
  // caddy cur '' → ERR caddy (Caddy is the only update-checked binary)
  assert.equal(d.updates?.err, 'caddy');
  assert.ok(d.warn.includes('update-check'));
  // rsyslog active → no admin-log warn
  assert.ok(!d.warn.includes('admin-log'));
  // window data
  assert.equal(d.nowMs, NOW);
  assert.equal(d.sinceSec, Math.floor(NOW / 1000) - 86400);
  assert.equal(d.dropped, 0);
  assert.equal(d.dot.conns, 0);
});

// W20 — a failed `ss` warns `listening` and reports null fields, never
// a fake "Listening · OK" / "0 active"
void test('getCheck warns listening when the ss probe fails', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const d = await getCheck(ctx);
  assert.equal(d.listening, null);
  assert.ok(d.warn.includes('listening'));
  assert.equal(d.dot.open, null);
});

// a missing store degrades the readers to empty like a missing file
// did (b3 rule)
void test('getCheck missing store → degraded counts', async () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx);
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  const d = await getCheck(ctx);
  assert.deepEqual(d.counts, { accounts: 0, profiles: 0, users: 0 });
  // a missing store reads unknown for the Entries row too
  assert.equal(d.scanEntries, null);
});

// roadmap 2b — the lists table alone drives the 'lists' warn since
// C2-3: an empty table, a failed download or a stale list all trip
// it; a missing store reads null and warns too
void test('getCheck lists fetch status → CheckData.lists + lists warn', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  const nowSec = Math.floor(NOW / 1000);
  // fixtureCtx's seeded store has an empty lists table → warn
  const d = await getCheck(ctx);
  assert.deepEqual(d.lists, {
    ageSec: null,
    bad: 0,
    domains: null,
    failed: 0,
    ok: 0,
    stale: 0,
    total: 0,
  });
  assert.ok(d.warn.includes('lists'));
  // two fresh ok rows → the warn clears
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'ads', url: 'https://b.example/y' },
    ]);
    updateListSourceStatus(db, 'https://a.example/x', {
      lastError: '',
      lastOk: String(nowSec - 3600),
      nameCount: 100,
    });
    updateListSourceStatus(db, 'https://b.example/y', {
      lastError: '',
      lastOk: String(nowSec - 7200),
      nameCount: 50,
    });
  } finally {
    db.close();
  }
  const d2 = await getCheck(ctx);
  assert.ok(d2.lists !== null);
  assert.equal(d2.lists.ok, 2);
  assert.equal(d2.lists.ageSec, 7200); // oldest fetch wins
  assert.ok(!d2.warn.includes('lists'));
  // a failed download trips the warn again (fresh last_ok stays)
  const db2 = openStore(ctx.dataDb);
  try {
    updateListSourceStatus(db2, 'https://a.example/x', {
      lastError: 'http 503',
      lastOk: String(nowSec - 3600),
      nameCount: 100,
    });
  } finally {
    db2.close();
  }
  const d3 = await getCheck(ctx);
  assert.equal(d3.lists?.failed, 1);
  assert.ok(d3.warn.includes('lists'));
});

// roadmap 4b — a [CADDY-OUT] line in the kernel window trips 'caddy-out'
// like 'dnsdist-out'; the journalctl fixture answers only the
// _TRANSPORT=kernel argv readKernelJournalLines sends
// (core/checks/since.ts), and the line matches no
// filterDroppedFirewallLines/filterAcceptedDotLines filter
void test('getCheck CADDY-OUT kernel line → caddy-out warn', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: (argv) =>
      argv.includes('_TRANSPORT=kernel')
        ? {
            stdout:
              'Nov 16 12:34:59 mini kernel: [CADDY-OUT] SRC=10.0.0.1 DST=198.51.100.9 DPT=80\n',
          }
        : { stdout: '' },
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  const d = await getCheck(ctx);
  assert.ok(d.warn.includes('caddy-out'));
});

// roadmap 4c — dnsdist's maintenance() dumps backend states to
// ctx.dnsdistUpstream as name=up|down lines; getCheck parses them into
// CheckData.upstream and warns `fallback`/`fallback-down`
void test('getCheck upstream states → upstream data + fallback warns', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  // no file → null, no fallback warns
  let d = await getCheck(ctx);
  assert.equal(d.upstream, null);
  assert.ok(!d.warn.includes('fallback'));
  assert.ok(!d.warn.includes('fallback-down'));
  // both up → unbound serves, dns4eu healthy: no warns
  writeFileSync(ctx.dnsdistUpstream, 'unbound=up\ndns4eu=up\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.upstream, { active: 'unbound', fallback: 'up' });
  assert.ok(!d.warn.includes('fallback'));
  assert.ok(!d.warn.includes('fallback-down'));
  // unbound down → traffic sits on the fallback → 'fallback' warn
  writeFileSync(ctx.dnsdistUpstream, 'unbound=down\ndns4eu=up\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.upstream, { active: 'fallback', fallback: 'up' });
  assert.ok(d.warn.includes('fallback'));
  assert.ok(!d.warn.includes('fallback-down'));
  // dns4eu down while unbound serves → 'fallback-down' warn only
  writeFileSync(ctx.dnsdistUpstream, 'unbound=up\ndns4eu=down\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.upstream, { active: 'unbound', fallback: 'down' });
  assert.ok(!d.warn.includes('fallback'));
  assert.ok(d.warn.includes('fallback-down'));
  // both down → 'fallback' + 'fallback-down'
  writeFileSync(ctx.dnsdistUpstream, 'unbound=down\ndns4eu=down\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.upstream, { active: 'none', fallback: 'down' });
  assert.ok(d.warn.includes('fallback'));
  assert.ok(d.warn.includes('fallback-down'));
  // dns4eu line absent → fallback 'unknown', still no warns
  writeFileSync(ctx.dnsdistUpstream, 'unbound=up\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.upstream, { active: 'unbound', fallback: 'unknown' });
  assert.ok(!d.warn.includes('fallback'));
  assert.ok(!d.warn.includes('fallback-down'));
  // unrecognized content → null like a missing file
  writeFileSync(ctx.dnsdistUpstream, 'garbage\n');
  d = await getCheck(ctx);
  assert.equal(d.upstream, null);
  assert.ok(!d.warn.includes('fallback'));
  assert.ok(!d.warn.includes('fallback-down'));
});

// the DoH USAGE row's data: dnsdist's maintenance() dumps per-minute
// buckets + a `last=` line to ctx.dnsdistDoh; getCheck sums the buckets
// inside the report window and nulls a `last=0`/missing file
void test('getCheck DoH dump → doh reqs + lastTimestamp', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  // no file → 0/never
  let d = await getCheck(ctx);
  assert.deepEqual(d.doh, { lastTimestamp: null, reqs: 0 });
  // three in-window requests over two buckets, one pre-window bucket
  const nowSec = Math.floor(NOW / 1000);
  const floor = Math.floor((nowSec - 86400) / 60) * 60;
  writeFileSync(
    ctx.dnsdistDoh,
    `last=${nowSec - 120}\n${floor - 60}=9\n${floor}=1\n${floor + 3600}=2\n`,
  );
  d = await getCheck(ctx);
  assert.equal(d.doh.reqs, 3);
  assert.equal(d.doh.lastTimestamp, nowSec - 120);
  // `last=0` (never hit) → null again
  writeFileSync(ctx.dnsdistDoh, 'last=0\n');
  d = await getCheck(ctx);
  assert.deepEqual(d.doh, { lastTimestamp: null, reqs: 0 });
});

// roadmap 4d D1 — the job-status record: the five cron jobs' files
// under adminAuditDir/jobs classify never/stale/fail/ok, the bundle
// drift pair joins as a derived entry, and any non-ok state warns 'jobs'
void test('getCheck jobs record → CheckData.jobs + jobs warn', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const nowSec = Math.floor(NOW / 1000);
  // no files → all five 'never', the warn fires
  let d = await getCheck(ctx);
  assert.deepEqual(d.jobs, [
    { msg: '', name: 'public-stats', state: 'never' },
    { msg: '', name: 'scan-worker', state: 'never' },
    { msg: '', name: 'scan-discover', state: 'never' },
    { msg: '', name: 'safesearch-update', state: 'never' },
    { msg: '', name: 'lists-update', state: 'never' },
    { msg: '', name: 'trim-stats', state: 'never' },
    { msg: '', name: 'bundle', state: 'ok' },
  ]);
  assert.ok(d.warn.includes('jobs'));
  // fresh OK files (the writer's real KEY= shape) → all ok, warn clears
  const dir = join(ctx.adminAuditDir, 'jobs');
  mkdirSync(dir, { recursive: true });
  for (const n of [
    'public-stats',
    'scan-worker',
    'scan-discover',
    'safesearch-update',
    'lists-update',
    'trim-stats',
  ]) {
    writeFileSync(join(dir, n), `OK=${nowSec}\nERR=\nMSG=\n`);
  }
  d = await getCheck(ctx);
  assert.ok(d.jobs.every((j) => j.state === 'ok'));
  assert.ok(!d.warn.includes('jobs'));
  // a failed run → 'fail' + the warn; the bundle entry stays 'ok'
  writeFileSync(
    join(dir, 'lists-update'),
    `OK=${nowSec - 100}\nERR=${nowSec}\nMSG=exit 1\n`,
  );
  d = await getCheck(ctx);
  assert.deepEqual(d.jobs.at(4), {
    msg: 'exit 1',
    name: 'lists-update',
    state: 'fail',
  });
  assert.ok(d.warn.includes('jobs'));
});

// roadmap 6b — the scan-review warn: done scan rows with verdict
// 'candidate' and reviewed_ms = 0 are the count; a missing queue DB
// reads null (no warn) and getCheck must not create it
const checkRunner = () =>
  makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  }).runner;

const insertCandidate = (
  ctx: Parameters<typeof scanQueueDbPath>[0],
  host: string,
  reviewedMs = 0,
) => {
  // scanQueueStatus opens (and so creates) the queue DB with the full schema
  scanQueueStatus(ctx);
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    db.prepare(
      'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
        'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
        'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
        "VALUES (?, ?, 'user', 'done', 'scam', 'candidate', 1, 0, ?, 0, '', NULL, NULL, '', ?, ?, ?, ?)",
    ).run(host, host, NOW, reviewedMs === 0 ? 'ct' : '', reviewedMs, NOW, NOW);
  } finally {
    db.close();
  }
};

void test('getCheck scan-review warn follows unreviewed candidates', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  // no queue DB at all → null scanReview, no warn, and the check must
  // not create queue.sqlite as a side effect
  let d = await getCheck(ctx);
  assert.equal(d.scanReview, null);
  assert.ok(!d.warn.includes('scan-review'));
  assert.equal(existsSync(scanQueueDbPath(ctx)), false);
  // an empty queue → 0 candidates, still no warn
  scanQueueStatus(ctx);
  assert.equal(existsSync(scanQueueDbPath(ctx)), true);
  d = await getCheck(ctx);
  assert.deepEqual(d.scanReview, { candidates: 0 });
  assert.ok(!d.warn.includes('scan-review'));
  // one unreviewed candidate → the count + the warn; a reviewed row is excluded
  insertCandidate(ctx, 'posti-scam.example');
  insertCandidate(ctx, 'reviewed.example', NOW - 3600 * 1000);
  d = await getCheck(ctx);
  assert.deepEqual(d.scanReview, { candidates: 1 });
  assert.ok(d.warn.includes('scan-review'));
});

void test('getCheck unreadable queue DB → null scanReview, no warn', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(scanQueueDbPath(ctx), 'not a sqlite database\n');
  const d = await getCheck(ctx);
  assert.equal(d.scanReview, null);
  assert.equal(d.scanDiscovery, null);
  assert.ok(!d.warn.includes('scan-review'));
});

void test('getCheck scanDiscovery lists per-source last runs', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  // no queue DB → null, like scanReview, and no db is created
  let d = await getCheck(ctx);
  assert.equal(d.scanDiscovery, null);
  assert.equal(existsSync(scanQueueDbPath(ctx)), false);
  // db exists but discovery never ran → empty list
  scanQueueStatus(ctx);
  d = await getCheck(ctx);
  assert.deepEqual(d.scanDiscovery, []);
  // kind='source' rows become {source, lastMs} entries
  markDiscoverySeen(ctx, 'source', 'ct', '', 'ct');
  markDiscoverySeen(ctx, 'source', 'traficom', '', 'traficom');
  d = await getCheck(ctx);
  assert.deepEqual(d.scanDiscovery, [
    { lastMs: NOW, source: 'ct' },
    { lastMs: NOW, source: 'traficom' },
  ]);
});

// roadmap 6d-2 — CheckData.scanEntries: active scan_entries count and the
// soonest expiry behind the DOMAIN SCAN section's Entries row
void test('getCheck scanEntries counts active rows and the soonest expiry', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  let d = await getCheck(ctx);
  assert.deepEqual(d.scanEntries, { active: 0, soonestMs: null });
  const db = openStore(ctx.dataDb);
  try {
    insertOrUpdateScanEntryRow(db, {
      brandKey: 'posti',
      expiresMs: NOW + 3 * 24 * 3600 * 1000,
      firstSeenMs: NOW,
      host: 'later.example.com',
      sessionId: '',
      source: 'scan',
      state: 'active',
      validatedMs: NOW,
    });
    insertOrUpdateScanEntryRow(db, {
      brandKey: 'posti',
      expiresMs: NOW + 24 * 3600 * 1000,
      firstSeenMs: NOW,
      host: 'sooner.example.com',
      sessionId: '',
      source: 'scan',
      state: 'active',
      validatedMs: NOW,
    });
    // closed and expired rows never count
    insertOrUpdateScanEntryRow(db, {
      brandKey: '',
      expiresMs: NOW + 3600 * 1000,
      firstSeenMs: NOW,
      host: 'closed.example.com',
      sessionId: '',
      source: 'manual',
      state: 'closed',
      validatedMs: NOW,
    });
  } finally {
    db.close();
  }
  d = await getCheck(ctx);
  assert.deepEqual(d.scanEntries, {
    active: 2,
    soonestMs: NOW + 24 * 3600 * 1000,
  });
});

// the ovh-dyn warn reads ctx.ovhDynLog: fresh (<15 min) and every
// non-empty line good/nochg — labeled `<host> <response>` lines and
// the old bare-response format both pass
void test('getCheck ovh-dyn log → ovh-dyn warn', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  // two labeled lines → no warn (the file's real mtime is after
  // FIXTURE_NOW, so the freshness check passes)
  writeFileSync(
    ctx.ovhDynLog,
    'dns.nxd.fi nochg 192.0.2.1\nnxd.fi good 192.0.2.1\n',
  );
  let d = await getCheck(ctx);
  assert.ok(!d.warn.includes('ovh-dyn'));
  // the old bare-response line still reads fine
  writeFileSync(ctx.ovhDynLog, 'nochg 192.0.2.1\n');
  d = await getCheck(ctx);
  assert.ok(!d.warn.includes('ovh-dyn'));
  // one bad labeled line → warn
  writeFileSync(ctx.ovhDynLog, 'dns.nxd.fi good 192.0.2.1\nnxd.fi badauth\n');
  d = await getCheck(ctx);
  assert.ok(d.warn.includes('ovh-dyn'));
  // a missing/empty log warns too
  const { ctx: ctx3 } = fixtureCtx();
  ctx3.dependencies.runner = checkRunner();
  d = await getCheck(ctx3);
  assert.ok(d.warn.includes('ovh-dyn'));
  // good lines but a stale mtime → warn
  const { ctx: ctx2 } = fixtureCtx();
  ctx2.dependencies.runner = checkRunner();
  writeFileSync(
    ctx2.ovhDynLog,
    'dns.nxd.fi nochg 192.0.2.1\nnxd.fi nochg 192.0.2.1\n',
  );
  const stale = new Date(FIXTURE_NOW - 1000 * 1000);
  utimesSync(ctx2.ovhDynLog, stale, stale);
  d = await getCheck(ctx2);
  assert.ok(d.warn.includes('ovh-dyn'));
});

// pin the serialized backup shape: the reader's internal timestampSeconds
// must map back to the API key `ts`, alongside count and free
void test('getCheck backup keeps the serialized count/free/ts keys', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = checkRunner();
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    'TS=1700000000\nCOUNT=42\nFREE=87\n',
  );
  const d = await getCheck(ctx);
  assert.deepEqual(d.backup, {
    count: '42',
    free: '87',
    ts: 1700000000,
  });
});
