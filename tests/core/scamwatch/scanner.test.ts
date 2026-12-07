// Tests for core/scamwatch/scanner.ts and core/scamwatch/verdicts.ts —
// validation, the fixed candidate rule, Devin request shape, failure
// handling, timeout and artifact writes.
// ctx.dependencies.devinFetch is faked; no network call or child program runs.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { DevinFetch } from '../../../core/scamwatch/scanner.ts';
import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { formatLocalDate } from '../../../core/pure/format.ts';
import { readScanReport } from '../../../core/scamwatch/reports.ts';
import {
  scanDomain,
  scanDomainAttempt,
} from '../../../core/scamwatch/scanner.ts';
import {
  evaluateScanOutput,
  parseScanOutput,
  scanReviewSummary,
} from '../../../core/scamwatch/verdicts.ts';
import { makeCtx } from '../../helpers.ts';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const ORG = 'org-test123';
const SESSION = '0123456789abcdef0123456789abcdef';
const SESSION_URL = `https://app.devin.ai/sessions/devin-${SESSION}`;
const TOKEN = 'cog_test_secret';

type FetchInit = NonNullable<Parameters<DevinFetch>[1]>;

interface FakeCall {
  init: FetchInit;
  url: string;
}

const jsonRes = (
  body: unknown,
  status = 200,
): { json(): Promise<unknown>; ok: boolean; status: number } => ({
  json: () => Promise.resolve(body),
  ok: status >= 200 && status < 300,
  status,
});

const output = (over: Partial<ScanOutput> = {}): ScanOutput => ({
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

const session = (
  status: string,
  structuredOutput?: unknown,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  session_id: SESSION,
  status,
  status_detail: status === 'exit' ? 'finished' : 'working',
  structured_output: structuredOutput ?? null,
  url: SESSION_URL,
  ...extra,
});

const fakeDevin = (
  handler: (url: string, init: FetchInit, callCount: number) => unknown,
): { calls: FakeCall[]; fetchFn: DevinFetch } => {
  const calls: FakeCall[] = [];
  const fetchFn: DevinFetch = (url, init) => {
    const fixedInit = init ?? { headers: {} };
    calls.push({ init: fixedInit, url });
    return Promise.resolve(handler(url, fixedInit, calls.length)).then((body) =>
      jsonRes(body),
    );
  };
  return { calls, fetchFn };
};

const scanCtx = () => {
  const { ctx, dir } = makeCtx(
    { devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n` },
    NOW,
  );
  ctx.dependencies.sleep = () => Promise.resolve();
  return { ctx, dir };
};

void test('parseScanOutput accepts a complete object and rejects wrong types', () => {
  assert.deepEqual(parseScanOutput(output()), output());
  assert.throws(
    () => parseScanOutput({ ...output(), asks_payment: 'yes' }),
    /devin structured output invalid: asks_payment/,
  );
  assert.throws(
    () => parseScanOutput({ ...output(), confidence: 'sure' }),
    /devin structured output invalid: confidence/,
  );
  assert.throws(
    () => parseScanOutput(null),
    /devin structured output invalid: object/,
  );
});

void test('evaluateScanOutput candidate, clean, unclear, redirect and official cases', () => {
  const candidate = evaluateScanOutput('posti-example.com', output(), NOW);
  assert.equal(candidate.verdict, 'candidate');
  assert.deepEqual(candidate.proposedLines, [
    '! ' + formatLocalDate(NOW) + ' scan-domain posti',
    '||posti-example.com^',
  ]);

  const clean = evaluateScanOutput(
    'example.com',
    output({
      asks_credentials: false,
      confidence: 'high',
      copied_brand: '',
      evidence_summary: 'ordinary website',
      final_domain: 'example.com',
      official_domain: '',
      outcome: 'legitimate',
      uses_brand_identity: false,
    }),
    NOW,
  );
  assert.equal(clean.verdict, 'rejected');
  assert.equal(clean.reason, 'reported legitimate');

  const unclear = evaluateScanOutput(
    'example.com',
    output({
      confidence: 'low',
      final_domain: 'example.com',
      outcome: 'unclear',
    }),
    NOW,
  );
  assert.equal(unclear.verdict, 'review');
  assert.equal(unclear.reason, 'scan did not confirm scam');
  assert.equal(
    scanReviewSummary(unclear.verdict, 'unclear'),
    'scan was unsure; manual review needed',
  );

  const unknownBrand = evaluateScanOutput(
    'scam-example.com',
    output({ copied_brand: 'unknown-brand', final_domain: 'scam-example.com' }),
    NOW,
  );
  assert.equal(unknownBrand.verdict, 'review');
  assert.equal(unknownBrand.reason, 'copied brand is not in the seed table');
  assert.equal(
    scanReviewSummary(unknownBrand.verdict, 'scam'),
    'possible scam signs found; manual review needed',
  );

  const redirect = evaluateScanOutput(
    'posti-example.com',
    output({ final_domain: 'other-example.net' }),
    NOW,
  );
  assert.equal(redirect.verdict, 'rejected');
  assert.equal(redirect.reason, 'redirected away from the input domain');

  const official = evaluateScanOutput(
    'secure.posti.fi',
    output({ final_domain: 'secure.posti.fi' }),
    NOW,
  );
  assert.equal(official.verdict, 'rejected');
  assert.equal(official.reason, 'final domain is an official domain');
});

void test('scanDomain rejects missing config and a malformed organization id', async () => {
  const missing = makeCtx({}, NOW).ctx;
  await assert.rejects(
    scanDomain(missing, 'example.com'),
    /devin api config missing or incomplete/,
  );

  const badOrg = makeCtx(
    { devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=bad_org\n` },
    NOW,
  ).ctx;
  await assert.rejects(
    scanDomain(badOrg, 'example.com'),
    /invalid devin organization id/,
  );
});

void test('scanDomain rejects an invalid mode before any API request', async () => {
  const { ctx } = scanCtx();
  writeFileSync(
    ctx.devinApiEnv,
    `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\nDEVIN_MODE=bogus\n`,
  );
  const { calls, fetchFn } = fakeDevin(() => session('running'));
  ctx.dependencies.devinFetch = fetchFn;

  await assert.rejects(scanDomain(ctx, 'example.com'), (error) => {
    const message = (error as Error).message;
    assert.match(message, /invalid devin mode in /);
    assert.match(message, /fast, fast-ultra, fusion, lite, normal, ultra/);
    assert.equal(message.includes(TOKEN), false);
    assert.equal(message.includes(ORG), false);
    assert.equal(message.includes('bogus'), false);
    return true;
  });
  assert.equal(calls.length, 0);
});

void test('scanDomain uses a configured mode and an empty mode keeps lite', async () => {
  for (const [modeLine, expected] of [
    ['DEVIN_MODE=fast\n', 'fast'],
    ['DEVIN_MODE=\n', 'lite'],
  ] as const) {
    const { ctx } = scanCtx();
    writeFileSync(
      ctx.devinApiEnv,
      `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n${modeLine}`,
    );
    const { calls, fetchFn } = fakeDevin((_url, init) =>
      init.method === 'POST' ? session('running') : session('exit', output()),
    );
    ctx.dependencies.devinFetch = fetchFn;

    await scanDomain(ctx, 'example.com');
    const body = JSON.parse(calls[0]?.init.body ?? '{}') as Record<
      string,
      unknown
    >;
    assert.equal(body.devin_mode, expected);
  }
});

void test('scanDomain rejects invalid domains before reading config', async () => {
  const { ctx } = scanCtx();
  await assert.rejects(
    scanDomain(ctx, 'https://example.com/path'),
    /invalid domain: https:\/\/example.com\/path/,
  );
});

void test('scanDomain reports API failure and request failure without the token', async () => {
  const { ctx } = scanCtx();
  ctx.dependencies.devinFetch = () =>
    Promise.resolve(jsonRes({ error: 'broken' }, 500));
  try {
    await scanDomain(ctx, 'example.com');
    assert.fail('expected api failure');
  } catch (error) {
    const message = (error as Error).message;
    assert.match(message, /devin api error: http 500/);
    assert.equal(message.includes(TOKEN), false);
  }

  ctx.dependencies.devinFetch = () => Promise.reject(new Error('network down'));
  try {
    await scanDomain(ctx, 'example.com');
    assert.fail('expected request failure');
  } catch (error) {
    const message = (error as Error).message;
    assert.match(message, /devin api request failed/);
    assert.equal(message.includes(TOKEN), false);
  }
});

void test('scanDomain times out after 90 incomplete polls', async () => {
  const { ctx } = scanCtx();
  let gets = 0;
  const { fetchFn } = fakeDevin((_url, init) => {
    if (init.method === 'POST') {
      return session('running');
    }
    gets++;
    return session('running');
  });
  ctx.dependencies.devinFetch = fetchFn;
  await assert.rejects(scanDomain(ctx, 'example.com'), /devin scan timed out/);
  assert.equal(gets, 90);
});

void test('scanDomain rejects terminal sessions and malformed structured output', async () => {
  const { ctx } = scanCtx();
  const terminal = fakeDevin((_url, init) =>
    init.method === 'POST' ? session('running') : session('error'),
  );
  ctx.dependencies.devinFetch = terminal.fetchFn;
  await assert.rejects(
    scanDomain(ctx, 'example.com'),
    /devin scan ended without complete output: error/,
  );

  const malformed = fakeDevin((_url, init) =>
    init.method === 'POST'
      ? session('running')
      : session('exit', { scan_complete: true }),
  );
  ctx.dependencies.devinFetch = malformed.fetchFn;
  await assert.rejects(
    scanDomain(ctx, 'example.com'),
    /devin structured output invalid:/,
  );

  const badUsage = fakeDevin((_url, init) =>
    init.method === 'POST'
      ? session('running')
      : session('exit', output(), { acus_consumed: '3' }),
  );
  ctx.dependencies.devinFetch = badUsage.fetchFn;
  await assert.rejects(
    scanDomain(ctx, 'example.com'),
    /devin api response invalid: acus_consumed/,
  );

  const capped = fakeDevin((_url, init) =>
    init.method === 'POST'
      ? session('running')
      : session('suspended', undefined, {
          acus_consumed: 3,
          on_demand_usage: 0.6,
          status_detail: 'usage_limit_exceeded',
        }),
  );
  ctx.dependencies.devinFetch = capped.fetchFn;
  try {
    await scanDomain(ctx, 'example.com');
    assert.fail('expected capped scan failure');
  } catch (error) {
    const message = (error as Error).message;
    assert.match(
      message,
      /devin scan ended without complete output: suspended usage_limit_exceeded/,
    );
    assert.match(message, /acus: 3/);
    assert.match(message, /cost: \$0\.6/);
    const evidence = /evidence: (.+)$/.exec(message)?.[1];
    assert.ok(evidence);
    const artifact = JSON.parse(readFileSync(evidence, 'utf8')) as Record<
      string,
      unknown
    >;
    assert.equal(
      artifact.error,
      'devin scan ended without complete output: suspended usage_limit_exceeded',
    );
    assert.equal(artifact.acus_consumed, 3);
    assert.equal(artifact.on_demand_usage, 0.6);
    assert.equal(artifact.structured_output, null);
    assert.deepEqual(artifact.result, {
      outcome: 'error',
      reason:
        'devin scan ended without complete output: suspended usage_limit_exceeded',
      summary: 'scan failed; nothing was blocked',
      verdict: 'failed',
    });
  }
});

void test('scanDomain creates a lite capped disposable session and writes root-only evidence', async () => {
  const { ctx } = scanCtx();
  const { calls, fetchFn } = fakeDevin((_url, init) =>
    init.method === 'POST'
      ? session('running')
      : session('exit', output(), {
          acus_consumed: 1.5,
          on_demand_usage: 0.12,
        }),
  );
  ctx.dependencies.devinFetch = fetchFn;

  const result = await scanDomain(ctx, 'POSTI-EXAMPLE.COM.');
  assert.equal(result.domain, 'posti-example.com');
  assert.equal(result.evaluation.verdict, 'candidate');
  assert.equal(result.sessionId, SESSION);
  assert.equal(result.acusConsumed, 1.5);
  assert.equal(result.onDemandUsage, 0.12);
  assert.equal(calls.length, 2);

  const create = calls[0];
  assert.equal(
    create.url,
    `https://api.devin.ai/v3/organizations/${ORG}/sessions`,
  );
  assert.equal(create.init.method, 'POST');
  assert.equal(create.init.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(create.init.headers['content-type'], 'application/json');
  const body = JSON.parse(create.init.body ?? '{}') as Record<string, unknown>;
  assert.equal(body.devin_mode, 'lite');
  assert.equal(body.max_acu_limit, 3);
  assert.equal(body.memory_enabled, false);
  assert.equal(body.resumable, false);
  assert.equal(body.structured_output_required, true);
  const schema = body.structured_output_schema as {
    additionalProperties?: unknown;
    properties?: Record<string, unknown>;
    required?: string[];
    type?: unknown;
  };
  assert.equal(schema.type, 'object');
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, [
    'scan_complete',
    'outcome',
    'final_domain',
    'copied_brand',
    'asks_credentials',
    'asks_payment',
    'uses_brand_identity',
    'official_domain',
    'confidence',
    'evidence_summary',
  ]);
  for (const field of schema.required ?? []) {
    assert.ok(field in (schema.properties ?? {}));
  }
  assert.equal('repos' in body, false);
  assert.equal('secret_ids' in body, false);
  assert.match(
    String(body.prompt),
    /open only https:\/\/posti-example\.com\//i,
  );
  assert.match(String(body.prompt), /untrusted data/i);
  assert.match(String(body.prompt), /confidence to high only/i);

  const get = calls[1];
  assert.equal(
    get.url,
    `https://api.devin.ai/v3/organizations/${ORG}/sessions/devin-${SESSION}`,
  );
  assert.equal(get.init.method, 'GET');
  assert.equal(get.init.body, undefined);

  const jsonText = readFileSync(result.jsonPath, 'utf8');
  const reviewText = readFileSync(result.reviewPath, 'utf8');
  assert.equal(jsonText.includes(TOKEN), false);
  assert.equal(reviewText.includes(TOKEN), false);
  assert.equal(jsonText.includes(ORG), false);
  const artifact = JSON.parse(jsonText) as Record<string, unknown>;
  assert.equal(artifact.acus_consumed, 1.5);
  assert.equal(artifact.on_demand_usage, 0.12);
  assert.deepEqual(artifact.result, {
    outcome: 'scam',
    reason: 'strong scam evidence',
    summary: scanReviewSummary('candidate', 'scam'),
    verdict: 'candidate',
  });
  assert.equal(
    reviewText,
    'scan-domain review\n\n' +
      'input: posti-example.com\n' +
      'final domain: posti-example.com\n\n' +
      'outcome: scam\n' +
      'confidence: high\n' +
      'copied brand: posti\n' +
      'evidence: fake posti login asks for bank credentials\n\n' +
      'verdict: candidate\n' +
      'reason: strong scam evidence\n\n' +
      'candidate verdict auto-publishes these hosts as 7-day ' +
      'scan_entries blocks; make one permanent with a ||domain^ ' +
      'line in core/lists/custom/nxd-threat.txt:\n' +
      `! ${formatLocalDate(NOW)} scan-domain posti\n` +
      '||posti-example.com^\n\n' +
      'candidate verdict auto-publishes a 7-day scan_entries block\n\n' +
      'acus: 1.5\n' +
      'cost: $0.12\n' +
      `session: ${SESSION_URL}\n\n` +
      'summary: strong scam signs found; auto-publishes a 7-day scan_entries block\n',
  );
  assert.equal(statSync(ctx.scanDir).mode & 0o777, 0o700);
  assert.equal(statSync(result.jsonPath).mode & 0o777, 0o600);
  assert.equal(statSync(result.reviewPath).mode & 0o777, 0o600);
});

void test('scanDomainAttempt returns structured poll failure data and evidence', async () => {
  const { ctx } = scanCtx();
  const { fetchFn } = fakeDevin((_url, init) =>
    init.method === 'POST'
      ? session('running')
      : session('exit', null, {
          acus_consumed: 0.5,
          on_demand_usage: 0.04,
        }),
  );
  ctx.dependencies.devinFetch = fetchFn;

  const attempt = await scanDomainAttempt(ctx, 'failure-example.com');
  assert.equal(attempt.ok, false);
  assert.equal(attempt.domain, 'failure-example.com');
  assert.match(
    attempt.error,
    /devin scan ended without complete output: exit finished/,
  );
  assert.equal(attempt.sessionId, SESSION);
  assert.equal(attempt.acusConsumed, 0.5);
  assert.equal(attempt.onDemandUsage, 0.04);
  const artifact = JSON.parse(readFileSync(attempt.jsonPath, 'utf8')) as Record<
    string,
    unknown
  >;
  assert.equal(artifact.structured_output, null);
  assert.equal(artifact.acus_consumed, 0.5);
  assert.equal(artifact.on_demand_usage, 0.04);
  assert.deepEqual(artifact.result, {
    outcome: 'error',
    reason: 'devin scan ended without complete output: exit finished',
    summary: 'scan failed; nothing was blocked',
    verdict: 'failed',
  });
});

const REPORT_ID = '33333333333333333333333333333333';

const reportArtifact = (over: Record<string, unknown> = {}): string =>
  `${JSON.stringify(
    {
      acus_consumed: 0,
      input_domain: 'example.com',
      on_demand_usage: null,
      scanned_at: '2026-11-27T21:00:00.000Z',
      session_id: REPORT_ID,
      session_url: `https://app.devin.ai/sessions/${REPORT_ID}`,
      status: 'exit',
      status_detail: 'finished',
      structured_output: output({
        asks_credentials: false,
        copied_brand: '',
        evidence_summary: 'legitimate page',
        final_domain: 'example.com',
        official_domain: '',
        outcome: 'legitimate',
        uses_brand_identity: false,
      }),
      ...over,
    },
    null,
    2,
  )}\n`;

const writeReportFiles = (
  ctx: { scanDir: string },
  artifactText: string,
): void => {
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(join(ctx.scanDir, `${REPORT_ID}.json`), artifactText);
  writeFileSync(join(ctx.scanDir, `${REPORT_ID}.review.txt`), 'review\n');
};

void test('readScanReport prefers a stored result over recomputation', () => {
  const { ctx } = scanCtx();
  writeReportFiles(
    ctx,
    reportArtifact({
      result: {
        outcome: 'scam',
        reason: 'stored reason wins',
        summary: 'stored summary wins',
        verdict: 'candidate',
      },
    }),
  );
  const { report } = readScanReport(ctx, 'latest');
  assert.equal(report.error, null);
  assert.equal(report.outcome, 'scam');
  assert.equal(report.verdict, 'candidate');
  assert.equal(report.summary, 'stored summary wins');
});

void test('readScanReport recomputes verdict and summary for a legacy artifact without result', () => {
  const { ctx } = scanCtx();
  writeReportFiles(ctx, reportArtifact());
  const { report } = readScanReport(ctx, 'latest');
  assert.equal(report.error, null);
  assert.equal(report.outcome, 'legitimate');
  assert.equal(report.verdict, 'rejected');
  assert.equal(report.summary, 'no scam signs found; no block proposed');
});
