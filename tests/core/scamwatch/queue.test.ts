// Tests for core/scamwatch/intake.ts and core/scamwatch/queue.ts —
// canonical intake, free prechecks, exact-host cache, dedupe, budget gates,
// expiry, locking and worker recording.
// Devin and dig are faked; no network or real DNS runs.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { DevinFetch } from '../../../core/scamwatch/scanner.ts';
import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  canonicalScanHost,
  scanBudgetHost,
  scanPrecheck,
} from '../../../core/scamwatch/intake.ts';
import {
  processScanQueue,
  scanQueueDbPath,
  scanQueueStatus,
  submitScan,
} from '../../../core/scamwatch/queue.ts';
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
  ctx.runner = dig.runner;
  ctx.sleep = () => Promise.resolve();
  return { ctx, dig, dir };
};

const successfulDevin = (ctx: { devinFetch?: DevinFetch }) => {
  const calls: { init: FetchInit; url: string }[] = [];
  ctx.devinFetch = (url, init) => {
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
  ctx.runner = nx.runner;
  assert.equal(await scanPrecheck(ctx, 'missing.example'), 'nonexistent');

  const servfail = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: SERVFAIL, id: 1\n',
    }),
  });
  ctx.runner = servfail.runner;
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
  ctx.devinFetch = () => Promise.resolve(jsonRes({ error: 'failed' }, 500));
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
  const baseFetch = ctx.devinFetch as DevinFetch;
  ctx.devinFetch = (url, init) => {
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
