// Tests for core/scamwatch/discovery.ts — brand matching, the crt.sh and
// Traficom adapters, and runDiscovery orchestration. ctx.dependencies.discoverFetch is
// a fake (text-only and streaming-body variants); dig answers NOERROR so
// every precheck falls through to the queue. No network runs.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { DiscoverFetchResponse } from '../../../core/scamwatch/discovery.ts';

import {
  hostMatchesBrand,
  runDiscovery,
} from '../../../core/scamwatch/discovery.ts';
import {
  getDiscoveryRow,
  scanQueueDbPath,
} from '../../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../../core/scamwatch/status.ts';
import { submitBackgroundScan } from '../../../core/scamwatch/submit.ts';
import { makeCtx, makeRunner, programPaths } from '../../helpers.ts';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const TRAFICOM = 'www.kyberturvallisuuskeskus.fi';
const RSS_URL = `https://${TRAFICOM}/feed/rss/fi`;

const discCtx = () => {
  const { ctx, dir } = makeCtx({}, NOW);
  ctx.dependencies.runner = makeRunner({
    [programPaths.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  }).runner;
  ctx.dependencies.sleep = () => Promise.resolve();
  return { ctx, dir };
};

interface FakeRes {
  body?: ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
  status?: number;
  text?: string;
}

const toResponse = (res: FakeRes): DiscoverFetchResponse => {
  const status = res.status ?? 200;
  const text = res.text ?? '';
  const headers = res.headers ?? {};
  return {
    body: res.body,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(text),
  };
};

// a body-less fake exercises the text() fallback path; streamRes covers
// readBody's chunk-counted streaming path with two chunks
const streamRes = (text: string): FakeRes => {
  const bytes = new TextEncoder().encode(text);
  const mid = Math.max(1, Math.floor(bytes.length / 2));
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, mid));
        controller.enqueue(bytes.slice(mid));
        controller.close();
      },
    }),
    text,
  };
};

const fakeFetch = (handler: (url: string) => FakeRes | undefined) => {
  const calls: string[] = [];
  const fetch = (url: string): Promise<DiscoverFetchResponse> => {
    calls.push(url);
    const res = handler(url);
    if (res === undefined) {
      return Promise.reject(new Error(`no fake route: ${url}`));
    }
    return Promise.resolve(toResponse(res));
  };
  return { calls, fetch };
};

const rssXml = (
  items: { link: string; pubMs: number; title: string }[],
): string =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n' +
  items
    .map(
      (item) =>
        `<item><title><![CDATA[${item.title}]]></title>` +
        `<link>${item.link}</link>` +
        `<pubDate>${new Date(item.pubMs).toUTCString()}</pubDate>` +
        `<guid>${item.link}</guid></item>\n`,
    )
    .join('') +
  '</channel></rss>\n';

const article = (link: string, title: string, pubMs: number) => ({
  link,
  pubMs,
  title,
});

const queueRow = (ctx: Parameters<typeof scanQueueDbPath>[0], host: string) => {
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    return db.prepare('SELECT * FROM scan_queue WHERE host = ?').get(host) as
      Record<string, unknown> | undefined;
  } finally {
    db.close();
  }
};

// --- brand matching ---------------------------------------------------

void test('hostMatchesBrand passes lookalike hyphenated brands and tori', () => {
  assert.equal(hostMatchesBrand('nordea-login.example.com'), true);
  assert.equal(hostMatchesBrand('posti-paketti.example.net'), true);
  // 'tori' joined the brand table this session
  assert.equal(hostMatchesBrand('tori-myynti.example.com'), true);
  assert.equal(hostMatchesBrand('secure-danskebank.example.org'), true);
});

void test('hostMatchesBrand filters non-brand hosts and substring traps', () => {
  assert.equal(hostMatchesBrand('example.com'), false);
  assert.equal(hostMatchesBrand('mailserver.example.fi'), false);
  // short keywords op/dna/yle need a token boundary on the dotted host
  assert.equal(hostMatchesBrand('shop.example.com'), false);
  assert.equal(hostMatchesBrand('dnatest.example.com'), false);
  assert.equal(hostMatchesBrand('yleareena-live.example.com'), false);
  assert.equal(hostMatchesBrand('op-login.example.com'), true);
  assert.equal(hostMatchesBrand('dna.example.net'), true);
  assert.equal(hostMatchesBrand('yle.example.org'), true);
});

// --- crt.sh adapter ---------------------------------------------------

const ctCert = (nameValue: string, notBefore: string) => ({
  issuer_name: 'CN=test-ca',
  name_value: nameValue,
  not_before: notBefore,
});

const ctRouter = (certsByKeyword: Record<string, unknown>) => {
  return (url: string): FakeRes | undefined => {
    const parsed = new URL(url);
    if (parsed.hostname !== 'crt.sh') {
      return undefined;
    }
    const kw = parsed.searchParams.get('q') ?? '';
    return { text: JSON.stringify(certsByKeyword[kw] ?? []) };
  };
};

void test('ct discovery queues fresh brand certs and drops old ones', async () => {
  const { ctx } = discCtx();
  const recent = new Date(NOW - 2 * 24 * 3600 * 1000).toISOString();
  const old = new Date(NOW - 40 * 24 * 3600 * 1000).toISOString();
  const fake = fakeFetch(
    ctRouter({
      nordea: [
        // multi-name name_value, a wildcard name and a non-keyword name
        ctCert(
          'nordea-login.example.com\n*.nordea-pay.example.net\nother.example.org',
          recent,
        ),
        ctCert('nordea-old.example.com', old),
      ],
    }),
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['ct']);
  const ct = result.sources[0];
  assert.equal(ct.error, '');
  assert.equal(ct.submitted, 2);
  assert.ok(queueRow(ctx, 'nordea-login.example.com') !== undefined);
  // the wildcard strip leaves nordea-pay.example.net
  assert.ok(queueRow(ctx, 'nordea-pay.example.net') !== undefined);
  // the non-keyword name never becomes a raw candidate; the 40-day-old
  // cert is outside the recency window
  assert.equal(queueRow(ctx, 'other.example.org'), undefined);
  assert.equal(queueRow(ctx, 'nordea-old.example.com'), undefined);
});

void test('ct official domains are filtered before submission', async () => {
  const { ctx } = discCtx();
  const recent = new Date(NOW - 24 * 3600 * 1000).toISOString();
  const fake = fakeFetch(
    ctRouter({
      nordea: [
        ctCert('nordea.fi', recent),
        ctCert('nordea-fake.example.com', recent),
      ],
    }),
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['ct']);
  const ct = result.sources[0];
  assert.equal(ct.results['official'], 1);
  assert.equal(ct.submitted, 1);
  assert.equal(queueRow(ctx, 'nordea.fi'), undefined);
});

void test('ct all-queries-fail is one source error, others still run', async () => {
  const { ctx } = discCtx();
  ctx.dependencies.discoverFetch = () =>
    Promise.reject(new Error('crt.sh down'));
  const result = await runDiscovery(ctx, ['ct']);
  assert.equal(result.sources[0].error, 'all crt.sh queries failed');
});

// --- Traficom adapter -------------------------------------------------

void test('traficom discovery extracts article candidates into the queue', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/posti-huijaus`;
  const items = [article(link, 'Posti-huijaus leviää', NOW - 24 * 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return {
        text:
          '<html><body><script>evil()</script>' +
          'Viestissä on linkki osoitteeseen https://posti-paketti.example.com/pay ' +
          'ja toinen osoite vero-maksu.example.net. ' +
          'Ohjeita löytyy sivulta neutral-site.example.org.</body></html>',
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  const traf = result.sources[0];
  assert.equal(traf.error, '');
  assert.equal(traf.submitted, 2);
  assert.equal(queueRow(ctx, 'posti-paketti.example.com')?.source, 'traficom');
  assert.equal(queueRow(ctx, 'posti-paketti.example.com')?.lane, 'background');
  assert.ok(queueRow(ctx, 'vero-maksu.example.net') !== undefined);
  // non-brand hosts from the same text are counted, never queued
  assert.ok((traf.results['noBrand'] ?? 0) > 0);
  // the item is marked seen after the successful parse
  assert.ok(getDiscoveryRow(ctx, 'item', link) !== undefined);
});

void test('traficom items off-host or non-https are never fetched', async () => {
  const { ctx } = discCtx();
  const offHost = article(
    'https://evil.example.com/phish',
    'Click here',
    NOW - 3600 * 1000,
  );
  const plain = article(
    `http://${TRAFICOM}/a/plain`,
    'Plain http',
    NOW - 3600 * 1000,
  );
  const fake = fakeFetch((url) =>
    url === RSS_URL ? { text: rssXml([offHost, plain]) } : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].error, '');
  assert.deepEqual(fake.calls, [RSS_URL]);
});

void test('traficom article redirects off the host are refused', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/redir`;
  const items = [article(link, 'Redirect test', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return {
        headers: { location: 'https://evil.example.com/x' },
        status: 302,
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].error, '');
  // the failed fetch leaves the item unseen — retried on a later run
  assert.equal(getDiscoveryRow(ctx, 'item', link), undefined);
});

void test('an oversized response is a per-source error', async () => {
  const { ctx } = discCtx();
  ctx.dependencies.discoverFetch = () =>
    Promise.resolve(toResponse({ text: 'x'.repeat(4 * 1024 * 1024 + 1) }));
  const result = await runDiscovery(ctx, ['traficom']);
  assert.match(result.sources[0].error, /response too large/);
});

void test('the streaming body path reads chunked responses', async () => {
  const { ctx } = discCtx();
  const recent = new Date(NOW - 24 * 3600 * 1000).toISOString();
  const fake = fakeFetch((url) => {
    const parsed = new URL(url);
    if (parsed.hostname !== 'crt.sh') {
      return undefined;
    }
    const kw = parsed.searchParams.get('q') ?? '';
    const certs =
      kw === 'nordea' ? [ctCert('nordea-stream.example.com', recent)] : [];
    return streamRes(JSON.stringify(certs));
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['ct']);
  assert.equal(result.sources[0].error, '');
  assert.ok(queueRow(ctx, 'nordea-stream.example.com') !== undefined);
});

void test('traficom item dedupe: a seen item is not refetched within 7 days', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/dedupe`;
  const items = [article(link, 'Dedupe test', NOW - 24 * 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return { text: '<html><body>nothing here</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  const firstCalls = fake.calls.length;
  await runDiscovery(ctx, ['traficom']);
  // the RSS is fetched again but the article is not
  assert.equal(fake.calls.length, firstCalls + 1);
  assert.equal(fake.calls.filter((u) => u === link).length, 1);
});

void test('traficom pubDate window drops items older than 14 days', async () => {
  const { ctx } = discCtx();
  const old = article(
    `https://${TRAFICOM}/a/old`,
    'Old news',
    NOW - 15 * 24 * 3600 * 1000,
  );
  const fresh = article(
    `https://${TRAFICOM}/a/fresh`,
    'Fresh news',
    NOW - 3600 * 1000,
  );
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml([old, fresh]) };
    }
    if (url.startsWith(`https://${TRAFICOM}/a/`)) {
      return { text: '<html><body>x</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  assert.equal(fake.calls.includes(old.link), false);
  assert.equal(fake.calls.includes(fresh.link), true);
});

void test('traficom fetches at most 10 articles per run', async () => {
  const { ctx } = discCtx();
  const items = Array.from({ length: 12 }, (_, i) =>
    article(
      `https://${TRAFICOM}/a/${i}`,
      `Item ${i}`,
      NOW - (i + 1) * 3600 * 1000,
    ),
  );
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url.startsWith(`https://${TRAFICOM}/a/`)) {
      return { text: '<html><body>x</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  assert.equal(fake.calls.filter((u) => u !== RSS_URL).length, 10);
});

void test('unknown-brand phishing articles become flag rows, brand articles do not', async () => {
  const { ctx } = discCtx();
  const unknownLink = `https://${TRAFICOM}/a/mystery`;
  const knownLink = `https://${TRAFICOM}/a/posti-scam`;
  const items = [
    article(unknownLink, 'Uusi huijaus leviää verkossa', NOW - 3600 * 1000),
    article(knownLink, 'Posti-phishing again', NOW - 2 * 3600 * 1000),
  ];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === unknownLink) {
      // phishing words but no brand keyword anywhere
      return {
        text: '<html><body>Tietojenkalastelu ja huijaus: uusi kauppa-portaali petkuttaa.</body></html>',
      };
    }
    if (url === knownLink) {
      return {
        text: '<html><body>Posti niminen huijaus pyytää posti-tunnuksia.</body></html>',
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].flagged, 1);
  const flag = getDiscoveryRow(ctx, 'flag', unknownLink);
  assert.equal(flag?.detail, 'Uusi huijaus leviää verkossa');
  assert.equal(flag.source, 'traficom');
  assert.equal(getDiscoveryRow(ctx, 'flag', knownLink), undefined);
});

void test('the unknown-brand flag cap stops at five per run', async () => {
  const { ctx } = discCtx();
  const items = Array.from({ length: 7 }, (_, i) =>
    article(
      `https://${TRAFICOM}/a/scam${i}`,
      `Huijaus numero ${i}`,
      NOW - (i + 1) * 3600 * 1000,
    ),
  );
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url.startsWith(`https://${TRAFICOM}/a/`)) {
      return { text: '<html><body>Phishing everywhere.</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].flagged, 5);
});

void test('multi-word brand names in article text are not flagged', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/danske`;
  const items = [article(link, 'Danske Bank -huijaus', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return {
        text: '<html><body>Danske Bankin nimenomainen huijaus pyytää tunnuksia.</body></html>',
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].flagged, 0);
  assert.equal(getDiscoveryRow(ctx, 'flag', link), undefined);
});

void test('failed article fetches count toward the 10-fetch cap', async () => {
  const { ctx } = discCtx();
  const items = Array.from({ length: 12 }, (_, i) =>
    article(
      `https://${TRAFICOM}/a/f${i}`,
      `Item ${i}`,
      NOW - (i + 1) * 3600 * 1000,
    ),
  );
  const fake = fakeFetch((url) =>
    url === RSS_URL ? { text: rssXml(items) } : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  assert.equal(fake.calls.filter((u) => u !== RSS_URL).length, 10);
});

void test('flag titles are stripped of control characters', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/evil`;
  const items = [article(link, 'Huijaus\u001b[2J\n.fake', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return { text: '<html><body>Phishing-artikkeli.</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  const flag = getDiscoveryRow(ctx, 'flag', link);
  assert.equal(flag?.detail, 'Huijaus [2J .fake');
});

void test('ct issues one query per uncovered brand keyword', async () => {
  const { ctx } = discCtx();
  const fake = fakeFetch(() => ({ text: '[]' }));
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['ct']);
  assert.equal(result.sources[0].error, '');
  // uncovered brand keys + hyphenated official spellings + 2 generic
  // terms; covered keys (poppankki/spankki/saastopankki/s-pankki via
  // 'pankki', omakanta via 'kanta', aldi-sued/aldi-nord via 'aldi',
  // deliveroo via 'vero') and keys under 4 chars add no query
  assert.equal(fake.calls.length, 158);
});

// --- PhishTank adapter -------------------------------------------------

const PHISH_CSV_URL = 'https://data.phishtank.com/data/online-valid.csv';

const phishCsv = (urls: string[]): string =>
  'phish_id,url,phish_detail_url,submission_time,verified,' +
  'verification_time,online,target\n' +
  urls
    .map(
      (url, i) =>
        `${9000000 + i},${url},http://www.phishtank.com/x,` +
        '2026-12-04T00:00:00+00:00,yes,2026-12-04T00:01:00+00:00,yes,Other',
    )
    .join('\n') +
  '\n';

void test('phishtank queues brand urls and drops the rest', async () => {
  const { ctx } = discCtx();
  const fake = fakeFetch((url) =>
    url === PHISH_CSV_URL
      ? {
          text: phishCsv([
            'https://nordea-login.example.com/verify',
            'https://unrelated-scam.example.org/',
            'https://nordea-login.example.com/verify',
          ]),
        }
      : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['phishtank']);
  const ph = result.sources[0];
  assert.equal(ph.error, '');
  assert.equal(ph.raw, 2);
  assert.equal(ph.matched, 1);
  assert.equal(ph.submitted, 1);
  assert.equal(ph.results['noBrand'], 1);
  const row = queueRow(ctx, 'nordea-login.example.com');
  assert.equal(row?.source, 'phishtank');
  assert.equal(queueRow(ctx, 'unrelated-scam.example.org'), undefined);
});

void test('phishtank skips the header and non-url lines', async () => {
  const { ctx } = discCtx();
  const csv =
    'phish_id,url,phish_detail_url\n' +
    '\n' +
    'not,a,csv,row\n' +
    '1,plain-text,x\n' +
    '2,https://posti-alert.example.net/,x\n';
  const fake = fakeFetch((url) =>
    url === PHISH_CSV_URL ? { text: csv } : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['phishtank']);
  const ph = result.sources[0];
  assert.equal(ph.error, '');
  assert.equal(ph.raw, 1);
  assert.equal(ph.invalid, 0);
});

void test('phishtank reports a fetch failure as a source error', async () => {
  const { ctx } = discCtx();
  ctx.dependencies.discoverFetch = () => Promise.reject(new Error('feed down'));
  const result = await runDiscovery(ctx, ['phishtank']);
  assert.notEqual(result.sources[0].error, '');
});

// --- runDiscovery orchestration ----------------------------------------

void test('a failed source never stops the other source', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/ok`;
  const items = [article(link, 'Traficom ok', NOW - 3600 * 1000)];
  ctx.dependencies.discoverFetch = (url) => {
    if (url === RSS_URL) {
      return Promise.resolve(toResponse({ text: rssXml(items) }));
    }
    if (url === link) {
      return Promise.resolve(
        toResponse({ text: '<html><body>x</body></html>' }),
      );
    }
    return Promise.reject(new Error('crt.sh down'));
  };
  const result = await runDiscovery(ctx);
  const ct = result.sources.find((s) => s.source === 'ct');
  const traf = result.sources.find((s) => s.source === 'traficom');
  assert.equal(ct?.error, 'all crt.sh queries failed');
  assert.equal(traf?.error, '');
});

void test('invalid candidates are counted, never thrown', async () => {
  const { ctx } = discCtx();
  const link = `https://${TRAFICOM}/a/invalid`;
  const items = [article(link, 'Invalid candidates', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      // an IP URL passes the article URL extraction but not intake
      return { text: '<html><body>see https://1.2.3.4/x now</body></html>' };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].invalid, 1);
});

void test('a successful run marks the source row with the test clock', async () => {
  const { ctx } = discCtx();
  const fake = fakeFetch((url) =>
    url === RSS_URL ? { text: rssXml([]) } : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  const mark = getDiscoveryRow(ctx, 'source', 'traficom');
  assert.equal(mark?.seenMs, NOW);
});

void test('seen suppression: a re-discovered host inside 30 days is not resubmitted', async () => {
  const { ctx } = discCtx();
  await submitBackgroundScan(ctx, 'posti-repeat.example.com', 'ct');
  const link = `https://${TRAFICOM}/a/repeat`;
  const items = [article(link, 'Repeat', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return {
        text: '<html><body>visit posti-repeat.example.com</body></html>',
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].results['seen'], 1);
  assert.equal(result.sources[0].submitted, 0);
  assert.equal(queueRow(ctx, 'posti-repeat.example.com')?.report_count, 1);
});

void test('the background lane cap shows as queue-full results without seen-marking', async () => {
  const { ctx } = discCtx();
  // fill the background lane directly — 50 queued background rows
  scanQueueStatus(ctx);
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    for (let i = 0; i < 50; i++) {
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
  const link = `https://${TRAFICOM}/a/flood`;
  const items = [article(link, 'Flood', NOW - 3600 * 1000)];
  const fake = fakeFetch((url) => {
    if (url === RSS_URL) {
      return { text: rssXml(items) };
    }
    if (url === link) {
      return {
        text: '<html><body>visit posti-flood.example.com</body></html>',
      };
    }
    return undefined;
  });
  ctx.dependencies.discoverFetch = fake.fetch;
  const result = await runDiscovery(ctx, ['traficom']);
  assert.equal(result.sources[0].results['queue-full'], 1);
  assert.equal(result.sources[0].submitted, 0);
  // queue-full is not terminal: no host seen-row, the feed retries next run
  assert.equal(
    getDiscoveryRow(ctx, 'host', 'posti-flood.example.com'),
    undefined,
  );
  assert.equal(queueRow(ctx, 'posti-flood.example.com'), undefined);
});

void test('runDiscovery writes the queue database inside ctx.scanDir', async () => {
  const { ctx, dir } = discCtx();
  const fake = fakeFetch((url) =>
    url === RSS_URL ? { text: rssXml([]) } : undefined,
  );
  ctx.dependencies.discoverFetch = fake.fetch;
  await runDiscovery(ctx, ['traficom']);
  assert.equal(scanQueueDbPath(ctx), join(dir, 'scan', 'queue.sqlite'));
});
