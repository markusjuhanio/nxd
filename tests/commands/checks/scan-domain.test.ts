// Tests for commands/checks/scan-domain.ts — URL intake, precheck answers,
// cache/queue output and one fake successful scan. Devin and dig are faked;
// no network or real DNS runs.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { main } from '../../../commands/checks/scan-domain.ts';
import { removeScanEntry } from '../../../core/lists/entries.ts';
import {
  formatLocalDate,
  formatLocalDateTime,
} from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { scanQueueDbPath } from '../../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../../core/scamwatch/status.ts';
import { submitScan } from '../../../core/scamwatch/submit.ts';
import {
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const ORG = 'org-test123';
const SESSION = 'devin-scan123';
const TOKEN = 'cog_test_secret';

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
    [programPaths.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  });
  ctx.dependencies.runner = dig.runner;
  ctx.dependencies.sleep = () => Promise.resolve();
  return { ctx, dig, dir };
};

const fakeScan = (
  ctx: { dependencies: { devinFetch?: unknown } },
  over: Partial<ScanOutput> = {},
) => {
  let posts = 0;
  ctx.dependencies.devinFetch = (_url: string, init?: { method?: string }) => {
    const body =
      init?.method === 'POST'
        ? (() => {
            posts += 1;
            return {
              session_id: SESSION,
              status: 'running',
              status_detail: 'working',
              url: `https://app.devin.ai/sessions/${SESSION}`,
            };
          })()
        : {
            acus_consumed: 1.5,
            on_demand_usage: 0.12,
            session_id: SESSION,
            status: 'exit',
            status_detail: 'finished',
            structured_output: scanOutput(over),
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
  return {
    posts: () => posts,
  };
};

void test('scan-domain usage and invalid input errors', async () => {
  const { ctx } = scanCtx();
  const first = makeIo();
  assert.equal(await runMain(main, ctx, [], first.io), 1);
  assert.equal(stderrText(first.err), 'usage: scan-domain <domain-or-url>\n');

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['example.com', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'usage: scan-domain <domain-or-url>\n');

  const invalid = makeIo();
  assert.equal(await runMain(main, ctx, ['not a domain'], invalid.io), 1);
  assert.equal(stderrText(invalid.err), 'invalid domain or url\n');
  assert.equal(stdoutText(invalid.out), '');
});

void test('scan-domain missing API config prints a scan error without secrets', async () => {
  const { ctx } = makeCtx({ devinApiEnv: `DEVIN_API_KEY=${TOKEN}\n` }, NOW);
  const dig = makeRunner({
    [programPaths.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  });
  ctx.dependencies.runner = dig.runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['example.net'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes('  answer       · scan error\n'));
  assert.ok(text.includes('devin api config missing or incomplete'));
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(ORG), false);
});

void test('scan-domain accepts a URL, answers official precheck and drops link parts', async () => {
  const { ctx } = scanCtx();
  const count = fakeScan(ctx);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['https://user:pass@www.posti.fi/path?token=abc#frag'],
      io,
    ),
    0,
  );
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain www.posti.fi\n'));
  assert.ok(text.includes('  answer       · host is official\n'));
  assert.equal(text.includes('token'), false);
  assert.equal(text.includes('abc'), false);
  assert.equal(text.includes('frag'), false);
  assert.equal(text.includes('user:pass'), false);
  assert.equal(text.includes('.json'), false);
  assert.equal(text.includes(SESSION), false);
  assert.equal(count.posts(), 0);
});

void test('scan-domain answers whitelisted without a paid scan', async () => {
  const { ctx } = scanCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example^\n',
  );
  const count = fakeScan(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['sub.white.example'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain sub.white.example\n'));
  assert.ok(text.includes('  answer       · host is whitelisted\n'));
  assert.equal(text.includes('.json'), false);
  assert.ok(text.endsWith('nothing was blocked\n'));
  assert.equal(count.posts(), 0);
});

void test('scan-domain prints scan verdict, proposed entry, artifact paths and no token', async () => {
  const { ctx } = scanCtx();
  fakeScan(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain posti-example.com\n'));
  assert.ok(text.includes('  verdict      · candidate\n'));
  assert.ok(text.includes('  outcome      · scam\n'));
  assert.ok(text.includes('  confidence   · high\n'));
  assert.ok(text.includes('  acus         · 1.5\n'));
  assert.ok(text.includes('  cost         · $0.12\n'));
  assert.ok(text.includes('  brand        · posti\n'));
  assert.ok(text.includes('  json         · '));
  assert.ok(text.includes('.json\n'));
  assert.ok(text.includes('  review       · '));
  assert.ok(text.includes('.review.txt\n'));
  assert.ok(
    text.includes(
      'proposed entry:\n! ' +
        formatLocalDate(NOW) +
        ' scan-domain posti\n||posti-example.com^\n',
    ),
  );
  assert.ok(
    text.includes(
      'candidate verdicts publish a 7-day scan_entries block ' +
        'automatically; make it permanent with a ||domain^ line in ' +
        'core/lists/custom/nxd-threat.txt\n',
    ),
  );
  assert.ok(
    text.endsWith('candidate verdict published a 7-day scan_entries block\n'),
  );
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(ORG), false);
});

void test('scan-domain reuses the exact-host cache on a repeated submission', async () => {
  const { ctx } = scanCtx();
  const count = fakeScan(ctx);
  const first = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], first.io), 0);
  const second = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['https://posti-example.com/again?token=x'],
      second.io,
    ),
    0,
  );
  const text = stdoutText(second.out);
  assert.ok(text.startsWith('scan-domain posti-example.com\n'));
  // the candidate verdict auto-published a scan_entries block on the
  // first scan, so the repeated submission hits the blocked precheck
  // before the cache — still no second paid scan
  assert.ok(text.includes('  answer       · host is already blocked\n'));
  // the closing line agrees: the existing block stays, nothing new blocked
  assert.ok(text.endsWith('the existing block stays\n'));
  assert.equal(text.includes('token'), false);
  assert.equal(count.posts(), 1);
});

void test('scan-domain stays queued when an older queued scan runs first', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_SCANS_PER_DAY=0\n');
  const first = await submitScan(ctx, 'older.example');
  assert.equal(first.kind, 'queued');
  writeFileSync(
    ctx.devinApiEnv,
    `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n`,
  );
  fakeScan(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['newer.example'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain newer.example\n'));
  assert.ok(text.includes('  answer       · scan is queued\n'));
  assert.ok(
    text.includes(
      '  detail       · an older queued scan was processed first\n',
    ),
  );
  assert.equal(text.includes('  verdict'), false);
});

void test('scan-domain leaves the row queued when the scan budget is exhausted', async () => {
  const { ctx } = scanCtx('\nSCAN_MAX_SCANS_PER_DAY=0\n');
  const count = fakeScan(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['budget.example'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes('  answer       · scan is queued\n'));
  assert.ok(
    text.includes(
      '  detail       · scan budget is exhausted; the row stays queued\n',
    ),
  );
  assert.equal(count.posts(), 0);
});

void test('scan-domain prints the review-list line for a review verdict and blocks nothing', async () => {
  const { ctx } = scanCtx();
  // medium confidence → verdict 'review': no auto-publish, but the row
  // joins the scan-queue review list
  fakeScan(ctx, { confidence: 'medium' });
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes('  verdict      · review\n'));
  assert.ok(
    text.includes('review verdict: joins the scan-queue review list\n'),
  );
  assert.ok(text.endsWith('nothing was blocked\n'));
});

// submit kinds with no coverage before the dispatch restructure:
// cached / active / backoff / queue-full and the nonexistent precheck
void test('scan-domain reuses the cached result once the block is lifted', async () => {
  const { ctx } = scanCtx();
  fakeScan(ctx);
  const first = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], first.io), 0);
  // the candidate verdict auto-published a scan_entries block; lifting
  // it lets the resubmit reach the cache instead of the blocked precheck
  await removeScanEntry(ctx, 'posti-example.com');
  const second = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], second.io), 0);
  const text = stdoutText(second.out);
  assert.ok(text.includes('  answer       · reused cached scan result\n'));
  assert.ok(text.includes('  outcome      · scam\n'));
  assert.ok(text.includes('  verdict      · candidate\n'));
  // scam outcomes cache for 6h (markScanDone, core/scamwatch/worker.ts)
  assert.ok(
    text.includes(
      `  cache until  · ${formatLocalDateTime(NOW + 6 * 3600 * 1000)}\n`,
    ),
  );
  assert.ok(text.endsWith('nothing was blocked\n'));
});

void test('scan-domain reports an already queued host as active', async () => {
  const { ctx } = scanCtx();
  const sub = await submitScan(ctx, 'queued.example');
  assert.equal(sub.kind, 'queued');
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['queued.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('  answer       · scan is already queued\n'));
  // the direct submit stored report_count 1; the resubmit bumps it to 2
  assert.ok(text.includes('  reports      · 2\n'));
  assert.ok(text.endsWith('nothing was blocked\n'));
});

void test('scan-domain answers backoff for a recently failed host', async () => {
  const { ctx } = scanCtx();
  scanQueueStatus(ctx);
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    db.prepare(
      'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
        'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
        'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
        "VALUES (?, ?, 'user', 'error', '', '', 1, 0, ?, 0, 'sess-err1', 0.5, 0.02, " +
        "'devin api 500', '', 0, ?, ?)",
    ).run('failed.example', 'failed.example', NOW, NOW, NOW);
  } finally {
    db.close();
  }
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['failed.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(
    text.includes('  answer       · scan failed recently; retry later\n'),
  );
  assert.ok(text.includes('  error        · devin api 500\n'));
  assert.ok(text.endsWith('nothing was blocked\n'));
});

void test('scan-domain reports a full queue without storing the host', async () => {
  const { ctx } = scanCtx();
  scanQueueStatus(ctx);
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    const ins = db.prepare(
      'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
        'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
        'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
        "VALUES (?, ?, 'user', 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', '', 0, ?, ?)",
    );
    for (let i = 0; i < 100; i++) {
      ins.run(`fill${i}.example`, `fill${i}.example`, NOW, NOW);
    }
  } finally {
    db.close();
  }
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['newdomain.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(
    text.includes('  answer       · queue is full; scan was not stored\n'),
  );
  assert.ok(text.endsWith('nothing was blocked\n'));
});

void test('scan-domain answers nonexistent on NXDOMAIN', async () => {
  const { ctx } = scanCtx();
  const nx = makeRunner({
    [programPaths.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 1\n',
    }),
  });
  ctx.dependencies.runner = nx.runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain ghost.example\n'));
  assert.ok(text.includes('  answer       · host does not exist\n'));
  assert.ok(text.endsWith('nothing was blocked\n'));
});

// worker states with no coverage: the pid lock reports 'busy', and a
// scan-error on an older queued row prints the shared detail
void test('scan-domain reports a busy scan worker', async () => {
  const { ctx } = scanCtx();
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(join(ctx.scanDir, '.worker.lock'), String(process.pid));
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['fresh.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('  answer       · scan is queued\n'));
  assert.ok(text.includes('  detail       · another scan worker is active\n'));
  assert.ok(text.endsWith('nothing was blocked\n'));
});

void test('scan-domain reports an older queued scan error processed first', async () => {
  const { ctx } = scanCtx();
  const first = await submitScan(ctx, 'older-fail.example');
  assert.equal(first.kind, 'queued');
  // the older row scans first; the devin api failure makes it a
  // scan-error for a different host while the new one stays queued
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    db.prepare('UPDATE scan_queue SET created_ms = ? WHERE host = ?').run(
      NOW - 1000,
      'older-fail.example',
    );
  } finally {
    db.close();
  }
  ctx.dependencies.devinFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ error: 'boom' }),
      ok: false,
      status: 500,
    });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['newer-ok.example'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('  answer       · scan is queued\n'));
  assert.ok(
    text.includes(
      '  detail       · an older queued scan was processed first\n',
    ),
  );
  assert.ok(text.endsWith('nothing was blocked\n'));
});
