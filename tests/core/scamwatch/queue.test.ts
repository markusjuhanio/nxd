// Tests for core/lists/host.ts, core/scamwatch/intake.ts and
// core/scamwatch/queue.ts — canonical intake, free prechecks,
// exact-host cache, dedupe, budget gates, expiry, locking and worker
// recording.
// Devin and dig are faked; no network or real DNS runs.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { DevinFetch } from '../../../core/scamwatch/scanner.ts';
import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import {
  scanEntryList,
  scanEntryPublish,
  scanEntryRemove,
} from '../../../core/lists/entries.ts';
import { canonicalScanHost } from '../../../core/lists/host.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  scanBudgetHost,
  scanPrecheck,
} from '../../../core/scamwatch/intake.ts';
import {
  discoveryGet,
  discoveryList,
  discoveryMark,
  markScanReviewed,
  scanQueueDbPath,
} from '../../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../../core/scamwatch/status.ts';
import {
  queueScanRevalidations,
  requestScanRevalidation,
  submitBackgroundScan,
  submitScan,
} from '../../../core/scamwatch/submit.ts';
import { processScanQueue } from '../../../core/scamwatch/worker.ts';
import { upsertScanEntryRow } from '../../../core/store/catalog.ts';
import { openStore, type ScanEntryRow } from '../../../core/store/db.ts';
import {
  bin,
  blkEntry,
  makeCtx,
  makeRunner,
  seedBundle,
} from '../../helpers.ts';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const ORG = 'org-test123';
const SESSION = 'devin-scan123';
const TOKEN = 'cog_test_secret';

type FetchInit = NonNullable<Parameters<DevinFetch>[1]>;

const jsonRes = (
  body: unknown,
  status = 200,
): { json(): Promise<unknown>; ok: boolean; status: number } => ({
  json: () => Promise.resolve(body),
  ok: status >= 200 && status < 300,
  status,
});

const scanOutput = (over: Partial<ScanOutput> = {}): ScanOutput => ({
  asks_credentials: true,
  asks_payment: false,
  confidence: 'high',
  copied_brand: 'posti',
  evidence_summary: 'fake posti login asks for bank credentials',
  final_domain: 'posti-example.com',
  official_domain: 'posti.fi',
  outcome: 'scam',
  scan_complete: true,
  uses_brand_identity: true,
  ...over,
});

const scanCtx = (extraEnv = '') => {
  const { ctx, dir } = makeCtx(
    {
      devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n` + extraEnv,
    },
    NOW,
  );
  const dig = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  });
  ctx.deps.runner = dig.runner;
  ctx.deps.sleep = () => Promise.resolve();
  return { ctx, dig, dir };
};

const successfulDevin = (ctx: { deps: { devinFetch?: DevinFetch } }) => {
  const calls: { init: FetchInit; url: string }[] = [];
  ctx.deps.devinFetch = (url, init) => {
    const fixedInit = init ?? { headers: {} };
    calls.push({ init: fixedInit, url });
    const body =
      fixedInit.method === 'POST'
        ? {
            session_id: SESSION,
            status: 'running',
            status_detail: 'working',
            url: `https://app.devin.ai/sessions/${SESSION}`,
          }
        : {
            acus_consumed: 1.5,
            on_demand_usage: 0.12,
            session_id: SESSION,
            status: 'exit',
            status_detail: 'finished',
            structured_output: scanOutput(),
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve(jsonRes(body));
  };
  return calls;
};

const queueRow = (ctx: Parameters<typeof scanQueueDbPath>[0], host: string) => {
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    return db
      .prepare('SELECT * FROM scan_queue WHERE host = ?')
      .get(host) as Record<string, unknown>;
  } finally {
    db.close();
  }
};

const attemptRows = (ctx: Parameters<typeof scanQueueDbPath>[0]) => {
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    return db.prepare('SELECT * FROM scan_attempts ORDER BY id').all();
  } finally {
    db.close();
  }
};

void test('canonicalScanHost reduces URLs to lowercase hosts and rejects IPs', () => {
  assert.equal(
    canonicalScanHost(
      '  HTTPS://User:Pass@WWW.Example.COM./a/b?token=x#frag  ',
    ),
    'www.example.com',
  );
  assert.equal(canonicalScanHost('Example.NET.'), 'example.net');
  assert.throws(() => canonicalScanHost(''), /invalid domain or url/);
  assert.throws(() => canonicalScanHost('1.2.3.4'), /invalid domain or url/);
  assert.throws(
    () => canonicalScanHost('https://[2001:db8::1]/x'),
    /invalid domain or url/,
  );
  assert.throws(
    () => canonicalScanHost('not a domain'),
    /invalid domain or url/,
  );
});

void test('scanBudgetHost groups approximate registrable domains', () => {
  assert.equal(scanBudgetHost('www.example.fi'), 'example.fi');
  assert.equal(scanBudgetHost('example.fi'), 'example.fi');
  assert.equal(scanBudgetHost('x.example.co.uk'), 'example.co.uk');
  assert.equal(scanBudgetHost('deep.x.example.com'), 'example.com');
});

void test('prechecks answer blocked, official and clear NXDOMAIN only', async () => {
  const { ctx } = scanCtx();
  seedBundle(ctx, { blocklist: [blkEntry('blocked.example', 1, 1)] });
  assert.equal(await scanPrecheck(ctx, 'www.blocked.example'), 'blocked');
  assert.equal(await scanPrecheck(ctx, 'www.posti.fi'), 'official');

  const nx = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 1\n',
    }),
  });
  ctx.deps.runner = nx.runner;
  assert.equal(await scanPrecheck(ctx, 'missing.example'), 'nonexistent');

  const servfail = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: SERVFAIL, id: 1\n',
    }),
  });
  ctx.deps.runner = servfail.runner;
  assert.equal(await scanPrecheck(ctx, 'unclear.example'), 'none');
});

void test('prechecks answer whitelisted before any deny or scan', async () => {
  const { ctx } = scanCtx();
  seedBundle(ctx, { blocklist: [blkEntry('both.example', 1, 1)] });
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example^\nexact.example.com\nboth.example\n',
  );
  assert.equal(await scanPrecheck(ctx, 'sub.white.example'), 'whitelisted');
  assert.equal(await scanPrecheck(ctx, 'white.example'), 'whitelisted');
  assert.equal(await scanPrecheck(ctx, 'exact.example.com'), 'whitelisted');
  assert.equal(await scanPrecheck(ctx, 'sub.exact.example.com'), 'none');
  assert.equal(await scanPrecheck(ctx, 'both.example'), 'whitelisted');
});

void test('submitScan answers whitelisted without storing a queue row', async () => {
  const { ctx } = scanCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example^\n',
  );
  const result = await submitScan(ctx, 'https://sub.white.example/path');
  assert.equal(result.kind, 'whitelisted');
  assert.equal(result.host, 'sub.white.example');
  assert.equal(existsSync(scanQueueDbPath(ctx)), false);
});

void test('the worker drops a queued row whose host became whitelisted', async () => {
  const { ctx } = scanCtx();
  const calls = successfulDevin(ctx);
  assert.equal((await submitScan(ctx, 'white.example')).kind, 'queued');
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example^\n',
  );
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'precheck');
  assert.equal(worker.host, 'white.example');
  assert.equal(worker.precheck, 'whitelisted');
  assert.equal(queueRow(ctx, 'white.example'), undefined);
  assert.equal(attemptRows(ctx).length, 0);
  assert.equal(calls.length, 0);
});

void test('submitScan stores only the canonical host and dedupes active rows', async () => {
  const { ctx } = scanCtx();
  const first = await submitScan(
    ctx,
    'https://user:pass@WWW.Example.NET/path?token=abc#frag',
  );
  assert.equal(first.kind, 'queued');
  assert.equal(first.host, 'www.example.net');
  const row = queueRow(ctx, 'www.example.net');
  assert.equal(row.host, 'www.example.net');
  assert.equal(row.budget_host, 'example.net');
  assert.equal(row.state, 'queued');
  assert.equal(JSON.stringify(row).includes('token'), false);
  assert.equal(JSON.stringify(row).includes('user:pass'), false);
  assert.equal(statSync(scanQueueDbPath(ctx)).mode & 0o777, 0o600);
  assert.equal(statSync(ctx.scanDir).mode & 0o777, 0o700);

  const second = await submitScan(ctx, 'www.example.net');
  assert.equal(second.kind, 'active');
  assert.equal(second.row.reportCount, 2);
});

void test('submitScan stores the source tag on the queue row', async () => {
  const { ctx } = scanCtx();
  // the public report form passes 'web' so scan-queue can show the origin
  const web = await submitScan(ctx, 'reported.example', 'web');
  assert.equal(web.kind, 'queued');
  assert.equal(queueRow(ctx, 'reported.example').source, 'web');
  // the default stays empty for CLI/manual submits
  const cli = await submitScan(ctx, 'manual.example');
  assert.equal(cli.kind, 'queued');
  assert.equal(queueRow(ctx, 'manual.example').source, '');
});

void test('worker records one scan, cache reuse, cost and artifact usage', async () => {
  const { ctx } = scanCtx();
  const calls = successfulDevin(ctx);
  assert.equal((await submitScan(ctx, 'posti-example.com')).kind, 'queued');
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scanned');
  assert.equal(worker.result.sessionId, SESSION);
  assert.equal(worker.row.state, 'done');
  assert.equal(worker.row.outcome, 'scam');
  assert.equal(worker.row.verdict, 'candidate');
  assert.equal(worker.row.acus, 1.5);
  assert.equal(worker.row.cost, 0.12);
  assert.equal(worker.row.cacheUntilMs, NOW + 6 * 3600 * 1000);
  assert.equal(existsSync(worker.result.jsonPath), true);
  assert.equal(existsSync(worker.result.reviewPath), true);
  assert.equal(attemptRows(ctx).length, 1);
  assert.deepEqual(
    attemptRows(ctx).map((r) => [
      (r as Record<string, unknown>).host,
      (r as Record<string, unknown>).acus,
      (r as Record<string, unknown>).cost,
    ]),
    [['posti-example.com', 1.5, 0.12]],
  );

  // the candidate verdict auto-published a scan_entries block, so a
  // repeat submission answers blocked before the cache gets a chance
  const blockedAgain = await submitScan(ctx, 'posti-example.com');
  assert.equal(blockedAgain.kind, 'blocked');
  // remove the entry and the exact-host cache answers instead
  await scanEntryRemove(ctx, 'posti-example.com');
  const again = await submitScan(ctx, 'https://posti-example.com/reused?x=1');
  assert.equal(again.kind, 'cached');
  assert.equal(calls.length, 2);
  const status = scanQueueStatus(ctx);
  assert.equal(status.monthScans, 1);
  assert.equal(status.monthAcu, 1.5);
  assert.equal(status.monthCost, 0.12);
  assert.equal(status.unknownUsage, 0);
});

void test('per-domain and global budget gates leave rows queued', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_DOMAIN_SCANS_PER_DAY=1\n');
  const calls = successfulDevin(ctx);
  await submitScan(ctx, 'a.example.com');
  assert.equal((await processScanQueue(ctx)).kind, 'scanned');
  await submitScan(ctx, 'b.example.com');
  const second = await processScanQueue(ctx);
  assert.equal(second.kind, 'budget');
  assert.equal(queueRow(ctx, 'b.example.com').state, 'queued');
  assert.equal(calls.length, 2);

  const limited = scanCtx('\nSCAN_MAX_SCANS_PER_DAY=0\n');
  successfulDevin(limited.ctx);
  await submitScan(limited.ctx, 'zero.example');
  assert.equal((await processScanQueue(limited.ctx)).kind, 'budget');
  assert.equal(queueRow(limited.ctx, 'zero.example').state, 'queued');
});

void test('invalid budget config fails before a scan starts', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_SCANS_PER_DAY=no\n');
  successfulDevin(ctx);
  await submitScan(ctx, 'bad-budget.example');
  await assert.rejects(
    processScanQueue(ctx),
    /invalid scan budget SCAN_MAX_SCANS_PER_DAY/,
  );
  assert.equal(queueRow(ctx, 'bad-budget.example').state, 'queued');
});

void test('scan errors are recorded without secrets and backoff repeats', async () => {
  const { ctx } = scanCtx();
  ctx.deps.devinFetch = () =>
    Promise.resolve(jsonRes({ error: 'failed' }, 500));
  await submitScan(ctx, 'failure.example');
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scan-error');
  assert.equal(worker.row.state, 'error');
  assert.match(worker.row.error, /devin api error: http 500/);
  assert.equal(worker.row.error.includes(TOKEN), false);
  assert.equal(worker.row.error.includes(ORG), false);
  assert.equal(attemptRows(ctx).length, 1);

  const again = await submitScan(ctx, 'failure.example');
  assert.equal(again.kind, 'backoff');
});

void test('a per-domain budget row does not block a different eligible domain', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_DOMAIN_SCANS_PER_DAY=1\n');
  const calls = successfulDevin(ctx);
  await submitScan(ctx, 'a.example.com');
  assert.equal((await processScanQueue(ctx)).kind, 'scanned');
  await submitScan(ctx, 'b.example.com');
  await submitScan(ctx, 'other.org');
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  db.prepare('UPDATE scan_queue SET created_ms = ? WHERE host = ?').run(
    NOW + 1000,
    'b.example.com',
  );
  db.prepare('UPDATE scan_queue SET created_ms = ? WHERE host = ?').run(
    NOW + 2000,
    'other.org',
  );
  db.close();

  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scanned');
  assert.equal(worker.host, 'other.org');
  assert.equal(queueRow(ctx, 'b.example.com').state, 'queued');
  assert.equal(queueRow(ctx, 'other.org').state, 'done');
  assert.equal(calls.filter(({ init }) => init.method === 'POST').length, 2);
});

void test('a completed error outcome gets the scan-error backoff', async () => {
  const { ctx } = scanCtx();
  const calls = successfulDevin(ctx);
  const baseFetch = ctx.deps.devinFetch as DevinFetch;
  ctx.deps.devinFetch = (url, init) => {
    if (init?.method !== 'POST') {
      return Promise.resolve(
        jsonRes({
          acus_consumed: 1.5,
          on_demand_usage: 0.12,
          session_id: SESSION,
          status: 'exit',
          status_detail: 'finished',
          structured_output: scanOutput({
            evidence_summary: 'the browser could not open the page',
            outcome: 'error',
          }),
          url: `https://app.devin.ai/sessions/${SESSION}`,
        }),
      );
    }
    return baseFetch(url, init);
  };
  await submitScan(ctx, 'outcome-error.example');
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scan-error');
  assert.equal(worker.row.state, 'error');
  assert.equal(worker.row.outcome, 'error');
  assert.equal(worker.row.error, 'scan outcome error');
  assert.equal(worker.row.sessionId, SESSION);

  const again = await submitScan(ctx, 'outcome-error.example');
  assert.equal(again.kind, 'backoff');
  assert.equal(calls.filter(({ init }) => init.method === 'POST').length, 1);
});

void test('worker lock is busy and expired queued rows are removed', async () => {
  const { ctx } = scanCtx();
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(join(ctx.scanDir, '.worker.lock'), String(process.pid));
  assert.equal((await processScanQueue(ctx)).kind, 'busy');

  const unlocked = scanCtx();
  await submitScan(unlocked.ctx, 'old.example');
  const db = new DatabaseSync(scanQueueDbPath(unlocked.ctx));
  db.prepare('UPDATE scan_queue SET created_ms = ? WHERE host = ?').run(
    NOW - 8 * 24 * 3600 * 1000,
    'old.example',
  );
  db.close();
  assert.equal((await processScanQueue(unlocked.ctx)).kind, 'none');
  assert.equal(queueRow(unlocked.ctx, 'old.example'), undefined);
});

void test('readScanBudgets rejects negative values through the worker', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_ACU_PER_MONTH=-1\n');
  await submitScan(ctx, 'negative.example');
  await assert.rejects(processScanQueue(ctx), NxdError);
});

// --- roadmap 6b: background lane, discovery bookkeeping, review -------

const fillBackgroundLane = (
  ctx: Parameters<typeof scanQueueDbPath>[0],
  count: number,
) => {
  scanQueueStatus(ctx); // creates the DB with the full schema
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    for (let i = 0; i < count; i++) {
      db.prepare(
        'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
          'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
          'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
          "VALUES (?, ?, 'background', 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', 'ct', 0, ?, ?)",
      ).run(`fill-${i}.example.com`, `fill-${i}.example.com`, NOW, NOW);
    }
  } finally {
    db.close();
  }
};

void test('submitBackgroundScan persists the background lane and source, then suppresses seen hosts', async () => {
  const { ctx } = scanCtx();
  const first = await submitBackgroundScan(
    ctx,
    'https://found.example.net/x',
    'ct',
  );
  assert.equal(first.kind, 'queued');
  const row = queueRow(ctx, 'found.example.net');
  assert.equal(row.lane, 'background');
  assert.equal(row.source, 'ct');
  // the host seen-row carries the source and the test clock
  const seen = discoveryGet(ctx, 'host', 'found.example.net');
  assert.equal(seen?.source, 'ct');
  assert.equal(seen.seenMs, NOW);
  // a repeat inside the 30-day window never reaches the queue
  const again = await submitBackgroundScan(ctx, 'found.example.net', 'ct');
  assert.equal(again.kind, 'seen');
  assert.equal(queueRow(ctx, 'found.example.net').report_count, 1);
});

void test('the background lane cap leaves user capacity free', async () => {
  const { ctx } = scanCtx();
  fillBackgroundLane(ctx, 50);
  const blocked = await submitBackgroundScan(ctx, 'extra.example.com', 'ct');
  assert.equal(blocked.kind, 'queue-full');
  // queue-full is not terminal: the host is not seen-suppressed
  assert.equal(discoveryGet(ctx, 'host', 'extra.example.com'), undefined);
  // a user submission still queues — the cap counts lanes separately
  const user = await submitScan(ctx, 'manual.example.com');
  assert.equal(user.kind, 'queued');
  assert.equal(queueRow(ctx, 'manual.example.com').lane, 'user');
});

void test('backoff is not terminal for background seen-marking', async () => {
  const { ctx } = scanCtx();
  ctx.deps.devinFetch = () =>
    Promise.resolve(jsonRes({ error: 'failed' }, 500));
  await submitScan(ctx, 'flaky.example.com');
  await processScanQueue(ctx);
  assert.equal(queueRow(ctx, 'flaky.example.com').state, 'error');
  const again = await submitBackgroundScan(
    ctx,
    'flaky.example.com',
    'traficom',
  );
  assert.equal(again.kind, 'backoff');
  assert.equal(discoveryGet(ctx, 'host', 'flaky.example.com'), undefined);
});

void test('a user re-submit promotes a queued background row to the user lane', async () => {
  const { ctx } = scanCtx();
  await submitBackgroundScan(ctx, 'promo.example.com', 'ct');
  assert.equal(queueRow(ctx, 'promo.example.com').lane, 'background');
  const resubmit = await submitScan(ctx, 'promo.example.com');
  assert.equal(resubmit.kind, 'active');
  const row = queueRow(ctx, 'promo.example.com');
  assert.equal(row.lane, 'user');
  assert.equal(row.report_count, 2);
});

// the pre-6b schema: no source/reviewed_ms columns, no scan_discovery
// table — openScanQueue must migrate it in place
const OLD_SCHEMA = `
CREATE TABLE scan_queue (
  host TEXT PRIMARY KEY,
  budget_host TEXT NOT NULL,
  lane TEXT NOT NULL,
  state TEXT NOT NULL,
  outcome TEXT NOT NULL,
  verdict TEXT NOT NULL,
  report_count INTEGER NOT NULL,
  scan_started_ms INTEGER NOT NULL,
  scan_finished_ms INTEGER NOT NULL,
  cache_until_ms INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  acus REAL,
  cost REAL,
  error TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE TABLE scan_attempts (
  id INTEGER PRIMARY KEY,
  host TEXT NOT NULL,
  budget_host TEXT NOT NULL,
  lane TEXT NOT NULL,
  started_ms INTEGER NOT NULL,
  acus REAL,
  cost REAL
);
`;

void test('a pre-6b queue.sqlite migrates: source/reviewed_ms columns and scan_discovery appear', () => {
  const { ctx } = scanCtx();
  mkdirSync(ctx.scanDir, { recursive: true });
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  db.exec(OLD_SCHEMA);
  db.prepare(
    'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
      'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
      'acus, cost, error, created_ms, updated_ms) ' +
      "VALUES ('old.example.com', 'old.example.com', 'user', 'done', 'scam', 'candidate', 1, 0, ?, 0, '', NULL, NULL, '', ?, ?)",
  ).run(NOW, NOW, NOW);
  db.close();
  // the command path (scanQueueStatus) opens the DB and migrates it
  const status = scanQueueStatus(ctx);
  assert.equal(status.rows.length, 1);
  assert.equal(status.rows[0].source, '');
  assert.equal(status.rows[0].reviewedMs, 0);
  assert.equal(status.candidates, 1);
  const check = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    const cols = (
      check.prepare('PRAGMA table_info(scan_queue)').all() as { name: string }[]
    ).map((c) => c.name);
    assert.ok(cols.includes('source'));
    assert.ok(cols.includes('reviewed_ms'));
    check.prepare('SELECT * FROM scan_discovery').all();
  } finally {
    check.close();
  }
});

void test('scanQueueStatus aggregates sources, candidates and reviewCandidates', async () => {
  const { ctx } = scanCtx();
  const calls = successfulDevin(ctx);
  await submitBackgroundScan(ctx, 'posti-example.com', 'ct');
  await submitBackgroundScan(ctx, 'traf-host.example.com', 'traficom');
  // stagger created_ms so the ct row scans first (same-ms ties are
  // unspecified), and scan it into a done candidate row — the user lane
  // would scan first, so the manual submission happens only after
  const order = new DatabaseSync(scanQueueDbPath(ctx));
  order
    .prepare('UPDATE scan_queue SET created_ms = ? WHERE host = ?')
    .run(NOW - 1000, 'posti-example.com');
  order.close();
  const done = await processScanQueue(ctx);
  assert.equal(done.kind, 'scanned');
  assert.equal(calls.length > 0, true);
  await submitScan(ctx, 'user-host.example.com');
  const status = scanQueueStatus(ctx);
  const bySource = new Map(status.sources.map((s) => [s.source, s]));
  // both hosts are seen-marked; the scanned one left the queued count,
  // the user lane never appears as a source
  assert.equal(bySource.get('ct')?.seen, 1);
  assert.equal(bySource.get('traficom')?.seen, 1);
  assert.equal(bySource.has(''), false);
  const scanned = status.rows.find((r) => r.state === 'done');
  assert.ok(scanned !== undefined);
  assert.equal(scanned.verdict, 'candidate');
  const scannedStat = bySource.get(scanned.source);
  assert.equal(scannedStat?.proposals, 1);
  // the unreviewed candidate appears in both aggregations
  assert.equal(status.candidates, 1);
  assert.deepEqual(
    status.reviewCandidates.map((r) => r.host),
    [scanned.host],
  );
  // after review both clear
  assert.equal(markScanReviewed(ctx, scanned.host), true);
  const after = scanQueueStatus(ctx);
  assert.equal(after.candidates, 0);
  assert.equal(after.reviewCandidates.length, 0);
  // … but the proposals count keeps the row — it is still a candidate verdict
  assert.equal(
    after.sources.find((s) => s.source === scanned.source)?.proposals,
    1,
  );
  // kind='source' rows surface as per-source last-run times
  discoveryMark(ctx, 'source', 'ct', '', 'ct');
  discoveryMark(ctx, 'source', 'traficom', '', 'traficom');
  assert.deepEqual(scanQueueStatus(ctx).discoveryRuns, [
    { lastMs: NOW, source: 'ct' },
    { lastMs: NOW, source: 'traficom' },
  ]);
});

void test('markScanReviewed only touches done candidate rows', async () => {
  const { ctx } = scanCtx();
  successfulDevin(ctx);
  await submitScan(ctx, 'posti-example.com');
  assert.equal(markScanReviewed(ctx, 'posti-example.com'), false);
  assert.equal(markScanReviewed(ctx, 'missing.example.com'), false);
  await processScanQueue(ctx);
  assert.equal(markScanReviewed(ctx, 'posti-example.com'), true);
  assert.equal(queueRow(ctx, 'posti-example.com').reviewed_ms, NOW);
  // already reviewed → no second stamp
  assert.equal(markScanReviewed(ctx, 'posti-example.com'), false);
});

void test('a fresh rescan resets reviewed_ms to zero', async () => {
  const { ctx } = scanCtx();
  successfulDevin(ctx);
  await submitScan(ctx, 'posti-example.com');
  await processScanQueue(ctx);
  assert.equal(markScanReviewed(ctx, 'posti-example.com'), true);
  assert.equal(queueRow(ctx, 'posti-example.com').reviewed_ms, NOW);
  // the candidate verdict published a scan_entries block; remove it so
  // the resubmit passes the blocked precheck, and expire the cache so
  // the next submit re-queues the host
  await scanEntryRemove(ctx, 'posti-example.com');
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  db.prepare('UPDATE scan_queue SET cache_until_ms = 1 WHERE host = ?').run(
    'posti-example.com',
  );
  db.close();
  const again = await submitScan(ctx, 'posti-example.com');
  assert.equal(again.kind, 'queued');
  assert.equal(queueRow(ctx, 'posti-example.com').reviewed_ms, 0);
});

void test("kind='flag' discovery rows store and retrieve the detail text", () => {
  const { ctx } = scanCtx();
  discoveryMark(
    ctx,
    'flag',
    'https://www.kyberturvallisuuskeskus.fi/a/1',
    'Uusi huijaus liikkeellä',
    'traficom',
  );
  const got = discoveryGet(
    ctx,
    'flag',
    'https://www.kyberturvallisuuskeskus.fi/a/1',
  );
  assert.equal(got?.detail, 'Uusi huijaus liikkeellä');
  assert.equal(got.source, 'traficom');
  assert.equal(got.seenMs, NOW);
  const list = discoveryList(ctx, 'flag');
  assert.equal(list.length, 1);
  assert.equal(list[0].detail, 'Uusi huijaus liikkeellä');
  // non-flag kinds keep an empty detail
  discoveryMark(ctx, 'host', 'plain.example.com', '', 'ct');
  assert.equal(discoveryGet(ctx, 'host', 'plain.example.com')?.detail, '');
});

// --- roadmap 6d-2: revalidation, auto-publish, review verdicts ---------

const DAY_MS = 24 * 3600 * 1000;

const seedScanEntry = (
  ctx: Parameters<typeof scanQueueDbPath>[0],
  row: Partial<ScanEntryRow> & { host: string },
): void => {
  const db = openStore(ctx.dataDb);
  try {
    upsertScanEntryRow(db, {
      brandKey: 'posti',
      expiresMs: NOW + 7 * DAY_MS,
      firstSeenMs: NOW,
      sessionId: '',
      source: 'scan',
      state: 'active',
      validatedMs: NOW,
      ...row,
    });
  } finally {
    db.close();
  }
};

// a finished scan whose output reads legitimate → verdict 'rejected',
// never a publish
const legitDevin = (ctx: { deps: { devinFetch?: DevinFetch } }) => {
  ctx.deps.devinFetch = (url, init) => {
    const body =
      init?.method === 'POST'
        ? {
            session_id: SESSION,
            status: 'running',
            status_detail: 'working',
            url: `https://app.devin.ai/sessions/${SESSION}`,
          }
        : {
            acus_consumed: 1.5,
            on_demand_usage: 0.12,
            session_id: SESSION,
            status: 'exit',
            status_detail: 'finished',
            structured_output: scanOutput({
              asks_credentials: false,
              copied_brand: '',
              evidence_summary: 'ordinary business page',
              outcome: 'legitimate',
              uses_brand_identity: false,
            }),
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve(jsonRes(body));
  };
};

void test('requestScanRevalidation inserts a background row for a new host', () => {
  const { ctx } = scanCtx();
  const expiresMs = NOW + 20 * 3600 * 1000;
  assert.equal(
    requestScanRevalidation(ctx, 'reval.example.com', expiresMs),
    true,
  );
  const row = queueRow(ctx, 'reval.example.com');
  assert.equal(row.state, 'queued');
  assert.equal(row.lane, 'background');
  assert.equal(row.revalidate_ms, expiresMs);
  assert.equal(row.report_count, 1);
  assert.equal(row.source, '');
  assert.equal(row.reviewed_ms, 0);
  assert.equal(row.created_ms, NOW);
});

void test('requestScanRevalidation requeues a done row and skips active/same-expiry rows', async () => {
  const { ctx } = scanCtx();
  successfulDevin(ctx);
  await submitScan(ctx, 'posti-example.com');
  await processScanQueue(ctx);
  assert.equal(queueRow(ctx, 'posti-example.com').state, 'done');
  // a first revalidation request requeues the done row: fields reset,
  // revalidate_ms carries the entry expiry it serves
  const expiresMs = NOW + 20 * 3600 * 1000;
  assert.equal(
    requestScanRevalidation(ctx, 'posti-example.com', expiresMs),
    true,
  );
  const row = queueRow(ctx, 'posti-example.com');
  assert.equal(row.state, 'queued');
  assert.equal(row.lane, 'background');
  assert.equal(row.revalidate_ms, expiresMs);
  assert.equal(row.outcome, '');
  assert.equal(row.verdict, '');
  assert.equal(row.cache_until_ms, 0);
  assert.equal(row.session_id, '');
  assert.equal(row.reviewed_ms, 0);
  assert.equal(row.created_ms, NOW);
  // a queued row is never double-queued
  assert.equal(
    requestScanRevalidation(ctx, 'posti-example.com', expiresMs),
    false,
  );
  // a done row already serving this exact expiry is not requeued either —
  // one rescan per expiry, even after the attempt failed
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  db.prepare("UPDATE scan_queue SET state = 'error' WHERE host = ?").run(
    'posti-example.com',
  );
  db.close();
  assert.equal(
    requestScanRevalidation(ctx, 'posti-example.com', expiresMs),
    false,
  );
  // … but an extended expiry requeues it
  assert.equal(
    requestScanRevalidation(ctx, 'posti-example.com', expiresMs + DAY_MS),
    true,
  );
  // a scanning row is out of reach too
  const scanning = new DatabaseSync(scanQueueDbPath(ctx));
  scanning
    .prepare("UPDATE scan_queue SET state = 'scanning' WHERE host = ?")
    .run('posti-example.com');
  scanning.close();
  assert.equal(
    requestScanRevalidation(ctx, 'posti-example.com', expiresMs + 2 * DAY_MS),
    false,
  );
});

void test('queueScanRevalidations queues only scan entries inside their last 24h', () => {
  const { ctx } = scanCtx();
  // scan-sourced, expiry 20h out → due
  seedScanEntry(ctx, {
    expiresMs: NOW + 20 * 3600 * 1000,
    host: 'due.example.com',
  });
  // scan-sourced but 3 days out → not due yet
  seedScanEntry(ctx, {
    expiresMs: NOW + 3 * DAY_MS,
    host: 'later.example.com',
  });
  // manual entries keep their owner-set expiry — never revalidated
  seedScanEntry(ctx, {
    expiresMs: NOW + 20 * 3600 * 1000,
    host: 'manual.example.com',
    source: 'manual',
  });
  // an expired row is not active
  seedScanEntry(ctx, {
    expiresMs: NOW - 1000,
    host: 'expired.example.com',
    state: 'expired',
  });
  assert.equal(queueScanRevalidations(ctx), 1);
  const due = queueRow(ctx, 'due.example.com');
  assert.equal(due.state, 'queued');
  assert.equal(due.revalidate_ms, NOW + 20 * 3600 * 1000);
  assert.equal(queueRow(ctx, 'later.example.com'), undefined);
  assert.equal(queueRow(ctx, 'manual.example.com'), undefined);
  assert.equal(queueRow(ctx, 'expired.example.com'), undefined);
  // a second pass finds the row already queued → nothing new
  assert.equal(queueScanRevalidations(ctx), 0);
});

void test('requestScanRevalidation respects the queued-row caps', () => {
  const { ctx } = scanCtx();
  scanQueueStatus(ctx);
  // fill the background lane — a revalidation request then returns
  // false and queueScanRevalidations retries once rows drain
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  const insert = db.prepare(
    'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, ' +
      'verdict, report_count, scan_started_ms, scan_finished_ms, ' +
      'cache_until_ms, session_id, error, created_ms, updated_ms) ' +
      "VALUES (?, ?, 'background', 'queued', '', '', 1, 0, 0, 0, '', '', ?, ?)",
  );
  for (let i = 0; i < 50; i += 1) {
    insert.run(`fill-${i}.example.com`, `fill-${i}.example.com`, NOW, NOW);
  }
  db.close();
  assert.equal(
    requestScanRevalidation(ctx, 'reval.example.com', NOW + 20 * 3600 * 1000),
    false,
  );
  assert.equal(queueRow(ctx, 'reval.example.com'), undefined);
});

void test('a user resubmit clears revalidate_ms with the other scan fields', async () => {
  const { ctx } = scanCtx();
  legitDevin(ctx);
  await submitScan(ctx, 'plain.example.net');
  await processScanQueue(ctx);
  assert.equal(queueRow(ctx, 'plain.example.net').verdict, 'rejected');
  // pretend the row once served a revalidation, and expire the cache so
  // the resubmit re-queues instead of answering cached
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  db.prepare(
    'UPDATE scan_queue SET revalidate_ms = ?, cache_until_ms = 1 WHERE host = ?',
  ).run(NOW + DAY_MS, 'plain.example.net');
  db.close();
  const again = await submitScan(ctx, 'plain.example.net');
  assert.equal(again.kind, 'queued');
  const row = queueRow(ctx, 'plain.example.net');
  assert.equal(row.revalidate_ms, 0);
  assert.equal(row.reviewed_ms, 0);
  assert.equal(row.lane, 'user');
});

void test('a review verdict joins the review queue like a candidate', async () => {
  const { ctx } = scanCtx();
  ctx.deps.devinFetch = (url, init) => {
    if (init?.method !== 'POST') {
      return Promise.resolve(
        jsonRes({
          acus_consumed: 1.5,
          on_demand_usage: 0.12,
          session_id: SESSION,
          status: 'exit',
          status_detail: 'finished',
          // medium confidence → verdict 'review', never a publish
          structured_output: scanOutput({ confidence: 'medium' }),
          url: `https://app.devin.ai/sessions/${SESSION}`,
        }),
      );
    }
    return Promise.resolve(
      jsonRes({
        session_id: SESSION,
        status: 'running',
        status_detail: 'working',
        url: `https://app.devin.ai/sessions/${SESSION}`,
      }),
    );
  };
  await submitScan(ctx, 'posti-example.com');
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scanned');
  assert.equal(worker.row.verdict, 'review');
  // no scan entry published — only candidates auto-publish
  assert.deepEqual(scanEntryList(ctx), []);
  // the review row shows in the status review list and counts
  const status = scanQueueStatus(ctx);
  assert.deepEqual(
    status.reviewCandidates.map((r) => r.host),
    ['posti-example.com'],
  );
  assert.equal(status.candidates, 1);
  assert.equal(markScanReviewed(ctx, 'posti-example.com'), true);
  assert.equal(scanQueueStatus(ctx).reviewCandidates.length, 0);
});

void test('a candidate verdict publishes a 7-day scan entry from the worker', async () => {
  const { ctx } = scanCtx();
  successfulDevin(ctx);
  await submitScan(ctx, 'posti-example.com');
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scanned');
  assert.equal(worker.row.verdict, 'candidate');
  const entries = scanEntryList(ctx);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.host, 'posti-example.com');
  assert.equal(entries[0]?.source, 'scan');
  assert.equal(entries[0]?.state, 'active');
  assert.equal(entries[0]?.brandKey, 'posti');
  assert.equal(entries[0]?.sessionId, SESSION);
  assert.equal(entries[0]?.expiresMs, NOW + 7 * DAY_MS);
});

void test('a revalidation scan bypasses the blocked precheck and a reject closes the entry', async () => {
  const { ctx } = scanCtx();
  legitDevin(ctx);
  // scanEntryPublish republishes blocklist.cdb, so the host is genuinely
  // blocked — the rescan must still run: the block is the entry being
  // revalidated
  const published = await scanEntryPublish(ctx, {
    brandKey: 'posti',
    firstSeenMs: NOW,
    host: 'reval.example.com',
    sessionId: SESSION,
  });
  assert.equal(published.published, true);
  assert.equal(await scanPrecheck(ctx, 'reval.example.com'), 'blocked');
  const calls = (() => {
    let n = 0;
    const wrap = ctx.deps.devinFetch as DevinFetch;
    ctx.deps.devinFetch = (url, init) => {
      n += 1;
      return wrap(url, init);
    };
    return () => n;
  })();
  assert.equal(
    requestScanRevalidation(ctx, 'reval.example.com', NOW + 20 * 3600 * 1000),
    true,
  );
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'scanned');
  assert.equal(worker.host, 'reval.example.com');
  assert.equal(worker.row.verdict, 'rejected');
  assert.equal(calls() > 0, true);
  // the reject closed the entry early instead of waiting for expiry
  assert.equal(
    scanEntryList(ctx).find((e) => e.host === 'reval.example.com')?.state,
    'closed',
  );
});

void test('a revalidation row hitting a nonexistent precheck is dropped and closes the entry', async () => {
  const { ctx } = scanCtx();
  const calls = successfulDevin(ctx);
  seedScanEntry(ctx, {
    expiresMs: NOW + 20 * 3600 * 1000,
    host: 'gone.example.com',
  });
  const nx = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 1\n',
    }),
  });
  ctx.deps.runner = nx.runner;
  assert.equal(
    requestScanRevalidation(ctx, 'gone.example.com', NOW + 20 * 3600 * 1000),
    true,
  );
  const worker = await processScanQueue(ctx);
  assert.equal(worker.kind, 'precheck');
  assert.equal(worker.host, 'gone.example.com');
  assert.equal(worker.precheck, 'nonexistent');
  // the queue row is gone, the entry closed, and no scan ran
  assert.equal(queueRow(ctx, 'gone.example.com'), undefined);
  assert.equal(
    scanEntryList(ctx).find((e) => e.host === 'gone.example.com')?.state,
    'closed',
  );
  assert.equal(calls.length, 0);
});
