// Tests for commands/checks/scan-domain.ts — usage/errors through runMain
// and one fake successful scan. ctx.devinFetch is faked; no network runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ScanOutput } from '../../../core/checks/scam-scan.ts';

import { main } from '../../../commands/checks/scan-domain.ts';
import { localYmd } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { makeCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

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

const scanCtx = () => {
  const { ctx, dir } = makeCtx(
    { devinApiEnv: `DEVIN_API_KEY=${TOKEN}\nDEVIN_ORG_ID=${ORG}\n` },
    NOW,
  );
  ctx.sleep = () => Promise.resolve();
  return { ctx, dir };
};

void test('scan-domain usage and invalid domain errors', async () => {
  const { ctx } = scanCtx();
  const first = makeIo();
  assert.equal(await runMain(main, ctx, [], first.io), 1);
  assert.equal(stderrText(first.err), 'usage: scan-domain <domain>\n');

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['example.com', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'usage: scan-domain <domain>\n');

  const invalid = makeIo();
  assert.equal(
    await runMain(main, ctx, ['https://example.com/path'], invalid.io),
    1,
  );
  assert.equal(
    stderrText(invalid.err),
    'invalid domain: https://example.com/path\n',
  );
  assert.equal(stdoutText(invalid.out), '');
});

void test('scan-domain missing API config error', async () => {
  const { ctx } = makeCtx({ devinApiEnv: `DEVIN_API_KEY=${TOKEN}\n` }, NOW);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['example.com'], io), 1);
  assert.match(stderrText(err), /devin api config missing or incomplete/);
  assert.equal(stderrText(err).includes(TOKEN), false);
  assert.equal(stdoutText(out), '');
});

void test('scan-domain prints verdict, proposed entry, artifact paths and no token', async () => {
  const { ctx } = scanCtx();
  ctx.devinFetch = (_url, init) => {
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
            structured_output: scanOutput(),
            url: `https://app.devin.ai/sessions/${SESSION}`,
          };
    return Promise.resolve({
      json: () => Promise.resolve(body),
      ok: true,
      status: 200,
    });
  };
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['posti-example.com'], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-domain posti-example.com\n'));
  assert.ok(text.includes('  verdict    · candidate\n'));
  assert.ok(text.includes('  outcome    · scam\n'));
  assert.ok(text.includes('  confidence · high\n'));
  assert.ok(text.includes('  acus       · 1.5\n'));
  assert.ok(text.includes('  cost       · $0.12\n'));
  assert.ok(text.includes('  brand      · posti\n'));
  assert.ok(text.includes('  json       · '));
  assert.ok(text.includes('.json\n'));
  assert.ok(text.includes('  review     · '));
  assert.ok(text.includes('.review.txt\n'));
  assert.ok(
    text.includes(
      'proposed entry:\n! ' +
        localYmd(NOW) +
        ' scan-domain posti\n||posti-example.com^\n',
    ),
  );
  assert.ok(
    text.includes(
      'copy approved lines into core/lists/custom/nxd-scamwatch.txt\n',
    ),
  );
  assert.ok(text.endsWith('nothing was blocked yet\n'));
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(ORG), false);
});
