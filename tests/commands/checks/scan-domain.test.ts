// Tests for commands/checks/scan-domain.ts — URL intake, precheck answers,
// cache/queue output and one fake successful scan. Devin and dig are faked;
// no network or real DNS runs.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ScanOutput } from '../../../core/scamwatch/verdicts.ts';

import { main } from '../../../commands/checks/scan-domain.ts';
import { localYmd } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { submitScan } from '../../../core/scamwatch/queue.ts';
import {
  bin,
  makeCtx,
  makeIo,
  makeRunner,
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
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  });
  ctx.deps.runner = dig.runner;
  ctx.deps.sleep = () => Promise.resolve();
  return { ctx, dig, dir };
};

const fakeScan = (
  ctx: { deps: { devinFetch?: unknown } },
  over: Partial<ScanOutput> = {},
) => {
  let posts = 0;
  ctx.deps.devinFetch = (_url: string, init?: { method?: string }) => {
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
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  });
  ctx.deps.runner = dig.runner;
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
        localYmd(NOW) +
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
