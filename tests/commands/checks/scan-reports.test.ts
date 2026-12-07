import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { main } from '../../../commands/checks/scan-reports.ts';
import { formatLocalDateTime } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { makeCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

const ID_NEW = '22222222222222222222222222222222';
const ID_OLD = '11111111111111111111111111111111';
const ORG = 'org-test123';
const TOKEN = 'cog_test_secret';
const TIME_NEW = '2026-11-27T21:02:00.000Z';
const TIME_OLD = '2026-11-27T21:00:00.000Z';

const scanOutput = (over: Partial<ScanOutput> = {}): ScanOutput => ({
  asks_credentials: false,
  asks_payment: false,
  confidence: 'high',
  copied_brand: '',
  evidence_summary: 'legitimate page',
  final_domain: 'example.com',
  official_domain: '',
  outcome: 'legitimate',
  scan_complete: true,
  uses_brand_identity: false,
  ...over,
});

const artifact = (
  id: string,
  domain: string,
  scannedAt: string,
  over: Record<string, unknown> = {},
): string =>
  `${JSON.stringify(
    {
      acus_consumed: 0,
      api_token: TOKEN,
      input_domain: domain,
      on_demand_usage: null,
      org_id: ORG,
      scanned_at: scannedAt,
      session_id: id,
      session_url: `https://app.devin.ai/sessions/${id}`,
      status: 'exit',
      status_detail: 'finished',
      structured_output: scanOutput({ final_domain: domain }),
      ...over,
    },
    null,
    2,
  )}\n`;

const legacyReview = (domain: string, id: string): string =>
  `scan-domain review\ninput: ${domain}\nverdict: rejected\nreason: reported legitimate\noutcome: legitimate\nconfidence: high\nacus: 0\ncost: -\ncopied brand: -\nfinal domain: ${domain}\nevidence: legitimate page\nsession: https://app.devin.ai/sessions/${id}\n\nno block entry proposed\n\nnothing was blocked by scan-domain\n`;

const currentReview = (domain: string, id: string): string =>
  `scan-domain review\n\ninput: ${domain}\nfinal domain: ${domain}\n\noutcome: legitimate\nconfidence: high\ncopied brand: -\nevidence: legitimate page\n\nverdict: rejected\nreason: reported legitimate\n\nno block entry proposed\n\nnothing was blocked by scan-domain\n\nacus: 0\ncost: -\nsession: https://app.devin.ai/sessions/${id}\n\nsummary: no scam signs found; no block proposed\n`;

const writeReport = (
  ctx: { scanDir: string },
  id: string,
  domain: string,
  scannedAt: string,
  over: Record<string, unknown> = {},
  reviewText: null | string = legacyReview(domain, id),
): void => {
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(
    join(ctx.scanDir, `${id}.json`),
    artifact(id, domain, scannedAt, over),
  );
  if (reviewText !== null) {
    writeFileSync(join(ctx.scanDir, `${id}.review.txt`), reviewText);
  }
};

void test('scan-reports usage and empty scan dir errors', async () => {
  const { ctx } = makeCtx({});
  for (const args of [['one', 'two'], [''], ['\u001b[31mx']]) {
    const io = makeIo();
    assert.equal(await runMain(main, ctx, args, io.io), 1);
    assert.equal(stderrText(io.err), 'usage: scan-reports [id|latest]\n');
  }

  const list = makeIo();
  assert.equal(await runMain(main, ctx, [], list.io), 0);
  assert.equal(stdoutText(list.out), 'scan-reports · none\n');

  const latest = makeIo();
  assert.equal(await runMain(main, ctx, ['latest'], latest.io), 1);
  assert.equal(stderrText(latest.err), 'no scan reports\n');
});

void test('scan-reports lists newest first and latest prints the review', async () => {
  const { ctx } = makeCtx({});
  writeReport(ctx, ID_OLD, 'example.com', TIME_OLD);
  writeReport(ctx, ID_NEW, 'example.org', TIME_NEW);

  const list = makeIo();
  assert.equal(await runMain(main, ctx, [], list.io), 0);
  assert.equal(
    stdoutText(list.out),
    `scan-reports · 2\n` +
      `  ${formatLocalDateTime(Date.parse(TIME_NEW))} · example.org · rejected · legitimate · 22222222\n` +
      `  ${formatLocalDateTime(Date.parse(TIME_OLD))} · example.com · rejected · legitimate · 11111111\n`,
  );

  const latest = makeIo();
  assert.equal(await runMain(main, ctx, ['latest'], latest.io), 0);
  assert.equal(
    stdoutText(latest.out),
    `${legacyReview('example.org', ID_NEW)}json: ${join(ctx.scanDir, `${ID_NEW}.json`)}\n\nsummary: no scam signs found; no block proposed\n`,
  );

  const detail = makeIo();
  assert.equal(await runMain(main, ctx, [ID_OLD.slice(0, 8)], detail.io), 0);
  assert.ok(stdoutText(detail.out).includes('input: example.com\n'));

  writeFileSync(
    join(ctx.scanDir, `${ID_NEW}.review.txt`),
    currentReview('example.org', ID_NEW),
  );
  const current = makeIo();
  assert.equal(await runMain(main, ctx, ['latest'], current.io), 0);
  const currentText = stdoutText(current.out);
  assert.equal(currentText.match(/^summary:/gm)?.length, 1);
  assert.ok(currentText.indexOf('json:') < currentText.indexOf('summary:'));
  assert.ok(
    currentText.endsWith('summary: no scam signs found; no block proposed\n'),
  );
});

void test('scan-reports not-found and ambiguous id errors', async () => {
  const { ctx } = makeCtx({});
  const missing = makeIo();
  assert.equal(await runMain(main, ctx, ['missing'], missing.io), 1);
  assert.equal(stderrText(missing.err), 'scan report not found: missing\n');

  const idA = 'abc11111111111111111111111111111';
  const idB = 'abc22222222222222222222222222222';
  writeReport(ctx, idA, 'example.com', TIME_OLD);
  writeReport(ctx, idB, 'example.org', TIME_NEW);
  const ambiguous = makeIo();
  assert.equal(await runMain(main, ctx, ['abc'], ambiguous.io), 1);
  assert.equal(stderrText(ambiguous.err), 'scan report id is ambiguous: abc\n');
});

void test('scan-reports prints failed scan details without control characters or secrets', async () => {
  const { ctx } = makeCtx({});
  writeReport(
    ctx,
    ID_OLD,
    'example.com',
    TIME_OLD,
    {
      acus_consumed: 1.5,
      error: 'devin scan ended without complete output: suspended\ninjected',
      on_demand_usage: 0.12,
      status: 'suspended',
      status_detail: 'inactivity',
      structured_output: null,
    },
    null,
  );

  const detail = makeIo();
  assert.equal(await runMain(main, ctx, ['latest'], detail.io), 0);
  assert.equal(
    stdoutText(detail.out),
    `scan-reports ${ID_OLD}\n` +
      '  error      · devin scan ended without complete output: suspended injected\n' +
      '  domain     · example.com\n' +
      `  time       · ${formatLocalDateTime(Date.parse(TIME_OLD))}\n` +
      '  status     · suspended inactivity\n' +
      '  acus       · 1.5\n' +
      '  cost       · $0.12\n' +
      '  summary    · scan failed; nothing was blocked\n' +
      `  json       · ${join(ctx.scanDir, `${ID_OLD}.json`)}\n`,
  );
});

void test('scan-reports rejects malformed artifacts', async () => {
  const { ctx } = makeCtx({});
  mkdirSync(ctx.scanDir, { recursive: true });
  writeFileSync(join(ctx.scanDir, `${ID_OLD}.json`), '{\n');
  const malformed = makeIo();
  assert.equal(await runMain(main, ctx, [], malformed.io), 1);
  assert.match(
    stderrText(malformed.err),
    /^scan report invalid: 1+\.json: json\n$/,
  );
});
