// Tests for commands/checks/scan-queue.ts — budget/queue display and secret
// exclusion. Devin and dig are faked; no network or real DNS runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/scan-queue.ts';
import {
  processScanQueue,
  submitScan,
} from '../../../core/checks/scan-queue.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  makeCtx,
  makeIo,
  makeRunner,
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
  ctx.runner = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  }).runner;
  ctx.sleep = () => Promise.resolve();
  return { ctx, dir };
};

void test('scan-queue usage error', async () => {
  const { ctx } = queueCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['extra'], io), 1);
  assert.equal(stderrText(err), 'usage: scan-queue\n');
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
  ctx.devinFetch = (_url: string, init?: { method?: string }) => {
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
  assert.ok(text.includes('  example.net\n'));
  assert.ok(text.includes('  state        · done\n'));
  assert.ok(text.includes('  outcome      · legitimate\n'));
  assert.ok(text.includes('  session      · devin-scan12…\n'));
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(ORG), false);
  assert.equal(text.includes('https://app.devin.ai'), false);
  assert.equal(text.includes(SESSION), false);
});
