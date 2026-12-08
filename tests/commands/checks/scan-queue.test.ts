// Tests for commands/checks/scan-queue.ts — budget/queue display and secret
// exclusion. Devin and dig are faked; no network or real DNS runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/scan-queue.ts';
import { formatLocalDate } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { markDiscoverySeen } from '../../../core/scamwatch/queue.ts';
import {
  requestScanRevalidation,
  submitBackgroundScan,
  submitScan,
} from '../../../core/scamwatch/submit.ts';
import { processScanQueue } from '../../../core/scamwatch/worker.ts';
import { insertOrUpdateScanEntryRow } from '../../../core/store/catalog.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const ORG = 'org-test123';
const SESSION = 'devin-scan1234567890';
const TOKEN = 'cog_test_secret';

const queueCtx = () => {
  const { ctx, dir } = makeCtx(
    { devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n` },
    NOW,
  );
  ctx.dependencies.runner = makeRunner({
    [programPaths.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  }).runner;
  ctx.dependencies.sleep = () => Promise.resolve();
  return { ctx, dir };
};

void test('scan-queue usage error', async () => {
  const { ctx } = queueCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['extra'], io), 1);
  assert.equal(stderrText(err), 'usage: scan-queue [review <host>]\n');
  assert.equal(stdoutText(out), '');
});

void test('scan-queue shows an empty queue and default budgets', async () => {
  const { ctx } = queueCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-queue\n'));
  assert.ok(text.includes('  scans 24h    · 0/4\n'));
  assert.ok(text.includes('  scans 30d    · 0/120\n'));
  assert.ok(text.includes('  acu 30d      · 0.00/30.00\n'));
  assert.ok(text.includes('  cost 30d     · $0.00 measured · unknown 0\n'));
  assert.ok(text.includes('newest rows:\n  -\n'));
});

void test('scan-queue shows scan cost rows without secrets or full session URLs', async () => {
  const { ctx } = queueCtx();
  ctx.dependencies.devinFetch = (_url: string, init?: { method?: string }) => {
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
            structured_output: {
              asks_credentials: false,
              asks_payment: false,
              confidence: 'high',
              copied_brand: '',
              evidence_summary: 'ordinary business page',
              final_domain: 'example.net',
              official_domain: '',
              outcome: 'legitimate',
              scan_complete: true,
              uses_brand_identity: false,
            },
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
  await submitScan(ctx, 'example.net');
  await processScanQueue(ctx);

  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes('  scans 24h    · 1/4\n'));
  assert.ok(text.includes('  scans 30d    · 1/120\n'));
  assert.ok(text.includes('  acu 30d      · 1.50/30.00\n'));
  assert.ok(text.includes('  cost 30d     · $0.12 measured · unknown 0\n'));
  assert.ok(
    text.includes('  example.net · done · legitimate · rejected · manual ·'),
  );
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(ORG), false);
  assert.equal(text.includes('https://app.devin.ai'), false);
  assert.equal(text.includes(SESSION), false);
});

void test('scan-queue shows an error row with its message indented', async () => {
  const { ctx } = queueCtx();
  ctx.dependencies.devinFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ error: 'failed' }),
      ok: false,
      status: 500,
    });
  await submitScan(ctx, 'err.example.net');
  await processScanQueue(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('  err.example.net · error · - · - · manual ·'));
  assert.ok(text.includes('\n    devin api error: http 500\n'));
});

// --- roadmap 6b: source rows, discovery block, review subcommand ------

const scamDevin = (ctx: { dependencies: { devinFetch?: unknown } }) => {
  ctx.dependencies.devinFetch = (_url: string, init?: { method?: string }) => {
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
            structured_output: {
              asks_credentials: true,
              asks_payment: false,
              confidence: 'high',
              copied_brand: 'posti',
              evidence_summary: 'fake posti login asks for bank credentials',
              final_domain: 'posti-scam.example.net',
              official_domain: 'posti.fi',
              outcome: 'scam',
              scan_complete: true,
              uses_brand_identity: true,
            },
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
};

void test('scan-queue shows the source row per queue row', async () => {
  const { ctx } = queueCtx();
  await submitScan(ctx, 'manual.example.net');
  await submitBackgroundScan(ctx, 'found.example.net', 'ct');
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('  found.example.net · queued · - · - · ct · -\n'));
  assert.ok(
    text.includes('  manual.example.net · queued · - · - · manual · -\n'),
  );
});

void test('scan-queue discovery block shows per-source counts and flag links', async () => {
  const { ctx } = queueCtx();
  await submitBackgroundScan(ctx, 'ct-host.example.net', 'ct');
  markDiscoverySeen(
    ctx,
    'flag',
    'https://www.kyberturvallisuuskeskus.fi/a/1',
    'Uusi huijaus liikkeellä',
    'traficom',
  );
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('discovery:\n'));
  assert.ok(text.includes('  ct · 1 seen · 1 queued · 0 proposals\n'));
  assert.ok(
    text.includes(
      '  flag · Uusi huijaus liikkeellä — https://www.kyberturvallisuuskeskus.fi/a/1\n',
    ),
  );
});

void test('scan-queue review block lists unreviewed candidates', async () => {
  const { ctx } = queueCtx();
  scamDevin(ctx);
  await submitScan(ctx, 'posti-scam.example.net');
  await processScanQueue(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('review:\n'));
  assert.ok(text.includes(`  posti-scam.example.net · manual · `));
});

void test('scan-queue review subcommand: usage, success, refusal, canonicalization', async () => {
  const { ctx } = queueCtx();
  scamDevin(ctx);
  await submitScan(ctx, 'posti-scam.example.net');
  await processScanQueue(ctx);
  // usage errors
  const noarg = makeIo();
  assert.equal(await runMain(main, ctx, ['review'], noarg.io), 1);
  assert.equal(stderrText(noarg.err), 'usage: scan-queue [review <host>]\n');
  const threeargs = makeIo();
  assert.equal(
    await runMain(main, ctx, ['review', 'a.example', 'x'], threeargs.io),
    1,
  );
  assert.equal(
    stderrText(threeargs.err),
    'usage: scan-queue [review <host>]\n',
  );
  // unknown host
  const unknown = makeIo();
  assert.equal(
    await runMain(main, ctx, ['review', 'missing.example'], unknown.io),
    1,
  );
  assert.equal(stdoutText(unknown.out), '');
  assert.equal(
    stderrText(unknown.err),
    'not an unreviewed scan: missing.example\n',
  );
  // success — with the input canonicalized from a full URL
  const ok = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['review', 'https://POSTI-SCAM.example.net/pay?x=1'],
      ok.io,
    ),
    0,
  );
  assert.equal(stdoutText(ok.out), 'reviewed posti-scam.example.net\n');
  // already reviewed → refused, and the review block is gone
  const again = makeIo();
  assert.equal(
    await runMain(main, ctx, ['review', 'posti-scam.example.net'], again.io),
    1,
  );
  const status = makeIo();
  await runMain(main, ctx, [], status.io);
  assert.equal(stdoutText(status.out).includes('review:\n'), false);
});

void test('scan-queue review refuses non-candidate and non-done rows', async () => {
  const { ctx } = queueCtx();
  // a still-queued row is not reviewable
  await submitScan(ctx, 'queued.example.net');
  const queued = makeIo();
  assert.equal(
    await runMain(main, ctx, ['review', 'queued.example.net'], queued.io),
    1,
  );
  assert.equal(stdoutText(queued.out), '');
  assert.equal(
    stderrText(queued.err),
    'not an unreviewed scan: queued.example.net\n',
  );
  // a done legitimate row (verdict rejected) is not reviewable either
  ctx.dependencies.devinFetch = (_url: string, init?: { method?: string }) => {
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
            structured_output: {
              asks_credentials: false,
              asks_payment: false,
              confidence: 'high',
              copied_brand: '',
              evidence_summary: 'ordinary business page',
              final_domain: 'queued.example.net',
              official_domain: '',
              outcome: 'legitimate',
              scan_complete: true,
              uses_brand_identity: false,
            },
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
  await processScanQueue(ctx);
  const legit = makeIo();
  assert.equal(
    await runMain(main, ctx, ['review', 'queued.example.net'], legit.io),
    1,
  );
  assert.equal(stdoutText(legit.out), '');
  assert.equal(
    stderrText(legit.err),
    'not an unreviewed scan: queued.example.net\n',
  );
});

// --- roadmap 6d-2: entries block and the revalidates mark --------------

void test('scan-queue lists active scan entries and the revalidates mark', async () => {
  const { ctx } = queueCtx();
  const db = openStore(ctx.dataDb);
  try {
    insertOrUpdateScanEntryRow(db, {
      brandKey: 'posti',
      expiresMs: NOW + 5 * 24 * 3600 * 1000,
      firstSeenMs: NOW,
      host: 'scan-scam.example.net',
      sessionId: '',
      source: 'scan',
      state: 'active',
      validatedMs: NOW,
    });
    insertOrUpdateScanEntryRow(db, {
      brandKey: '',
      expiresMs: NOW + 5 * 24 * 3600 * 1000,
      firstSeenMs: NOW,
      host: 'closed.example.net',
      sessionId: '',
      source: 'manual',
      state: 'closed',
      validatedMs: NOW,
    });
  } finally {
    db.close();
  }
  // a revalidation queue row carries the expiry it serves
  const expiresMs = NOW + 20 * 3600 * 1000;
  assert.equal(
    requestScanRevalidation(ctx, 'scan-scam.example.net', expiresMs),
    true,
  );
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('entries:\n'));
  assert.ok(
    text.includes(
      `  scan-scam.example.net · posti · scan · expires ${formatLocalDate(NOW + 5 * 24 * 3600 * 1000)}\n`,
    ),
  );
  // closed rows never list
  assert.equal(text.includes('closed.example.net'), false);
  // the queue row shows the revalidation date after the finish time
  assert.ok(
    text.includes(
      `  scan-scam.example.net · queued · - · - · manual · - · revalidates ${formatLocalDate(expiresMs)}\n`,
    ),
  );
});

void test('scan-queue without active entries prints no entries block', async () => {
  const { ctx } = queueCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out).includes('entries:\n'), false);
});
