// Tests for commands/checks/scan-worker.ts — the cron wrapper stays silent,
// lock-busy is a successful no-op, scan errors are data, and infrastructure
// errors still fail the job. Devin and dig are faked.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { main } from '../../../commands/checks/scan-worker.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { submitScan } from '../../../core/scamwatch/submit.ts';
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
const SESSION = 'devin-scan123';
const TOKEN = 'cog_test_secret';

const scanOutput = (): ScanOutput => ({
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
});

const workerCtx = (extraEnv = '') => {
  const { ctx, dir } = makeCtx(
    {
      devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n` + extraEnv,
    },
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

const fakeSuccess = (ctx: { dependencies: { devinFetch?: unknown } }) => {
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
            acus_consumed: 1,
            on_demand_usage: 0.08,
            session_id: SESSION,
            status: 'exit',
            status_detail: 'finished',
            structured_output: scanOutput(),
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
};

const jobText = (dir: string): string =>
  readFileSync(join(dir, 'admin-audit', 'jobs', 'scan-worker'), 'utf8');

void test('scan-worker scans one row silently and records job success', async () => {
  const { ctx, dir } = workerCtx();
  fakeSuccess(ctx);
  await submitScan(ctx, 'example.net');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  assert.match(jobText(dir), /^OK=\d+\n/m);
});

void test('scan-worker lock busy is a silent successful no-op', async () => {
  const { ctx, dir } = workerCtx();
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(join(ctx.scanDir, '.worker.lock'), String(process.pid));
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  assert.match(jobText(dir), /^OK=\d+\n/m);
});

void test('scan-worker treats a scan failure as scan data, not cron failure', async () => {
  const { ctx, dir } = workerCtx();
  ctx.dependencies.devinFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ error: 'failed' }),
      ok: false,
      status: 500,
    });
  await submitScan(ctx, 'failure.example');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
  assert.match(jobText(dir), /^OK=\d+\n/m);
});

void test('scan-worker invalid budget config fails the job record', async () => {
  const { ctx, dir } = workerCtx('\nSCAN_MAX_SCANS_PER_DAY=no\n');
  await submitScan(ctx, 'budget.example');
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stdoutText(out), '');
  assert.match(stderrText(err), /invalid scan budget SCAN_MAX_SCANS_PER_DAY/);
  assert.match(jobText(dir), /^ERR=\d+\nMSG=invalid scan budget/m);
});
