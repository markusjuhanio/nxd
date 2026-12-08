// core/scamwatch/discovery.ts — background candidate discovery:
// hourly cron fetches crt.sh certificate transparency, the
// Traficom/NCSC-FI RSS feed and the PhishTank verified-online CSV,
// keeps only hosts containing a brand
// keyword, and submits them to the private scan queue in the
// background lane. Traficom articles about scams that name no known
// brand are flagged for the owner — never queued, never scanned.
// All fetches are https-only, hop-checked and byte-capped; feed content
// can never steer the job to an arbitrary host.
import type { ServerContext } from '../runtime/context.ts';

import { canonicalizeScanHost } from '../lists/host.ts';
import { isValidDomainName } from '../pure/validate.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import { discoveryGet, discoveryMark, discoveryPrune } from './queue.ts';
import { submitBackgroundScan } from './submit.ts';
import {
  canonBrand,
  officialScanHost,
  SCAM_BRANDS,
  scanText,
} from './verdicts.ts';

// minimal fetch surface — tests inject a fake; global fetch satisfies
// it (same pattern as lists/fetch.ts ListFetch). `body` (the byte
// stream) and `headers` (read to walk redirect hops) are optional — a
// fake without them falls back to the text() path.
export interface DiscoverFetchResponse {
  body?: null | ReadableStream<Uint8Array>;
  headers?: { get(name: string): string | null };
  ok: boolean;
  status: number;
  text(): Promise<string>;
  url?: string;
}

export type DiscoverFetch = (
  url: string,
  init?: { redirect?: 'manual'; signal?: AbortSignal },
) => Promise<DiscoverFetchResponse>;

export const DISCOVERY_SOURCES = ['ct', 'traficom', 'phishtank'] as const;
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

const SOURCE_MIN_INTERVAL_MS: Record<DiscoverySource, number> = {
  ct: 0,
  phishtank: 0,
  traficom: 0,
};

const MAX_RAW_PER_SOURCE = 500;
const MAX_FLAGS_PER_RUN = 5;
const MAX_ARTICLES_PER_RUN = 10;
const TRAFICOM_ITEM_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const TRAFICOM_ITEM_RECHECK_MS = 7 * 24 * 3600 * 1000;
const TRAFICOM_HOST = 'www.kyberturvallisuuskeskus.fi';
const TRAFICOM_RSS_URL = `https://${TRAFICOM_HOST}/feed/rss/fi`;
const CT_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

const PHISH_WORDS = ['huijaus', 'phishing', 'tietojenkalastelu'];
// generic Finnish scam terms that are not brands — used both as host
// match keywords and as extra crt.sh queries
const GENERIC_KEYWORDS = ['vipps', 'pankki'] as const;

// crt.sh keyword queries — canonBrand of every SCAM_BRANDS key, min
// length 4 (op/dna/yle stay out: crt.sh would return floods of
// unrelated certs), plus the hyphenated spellings of official domains
// (canonBrand strips '-', so 'f-secure.com' certs need 'f-secure' as a
// query), plus GENERIC terms. Each entry costs one crt.sh
// request per run, so the list stays derived, not hand-copied —
// adding a brand to SCAM_BRANDS is the only edit needed. A key that
// contains another keyword is dropped: crt.sh matches substrings, so
// 'pankki' already covers poppankki/spankki and 'kanta' covers
// omakanta — separate queries would only add requests.
const CT_QUERY_KEYWORDS = (() => {
  const spellings = SCAM_BRANDS.flatMap((b) => [
    canonBrand(b.key),
    ...b.officialDomains
      .map((d) => d.split('.').at(-2) ?? '')
      .filter((s) => s.includes('-')),
  ]);
  const all = [
    ...new Set(spellings.filter((k) => k.length >= 4).concat(GENERIC_KEYWORDS)),
  ];
  return all.filter((k) => !all.some((o) => o !== k && k.includes(o)));
})();

// brand keywords: canonBrand of every SCAM_BRANDS key + label, plus the
// generic extras. Keywords >= 4 chars substring-match the squashed host;
// shorter ones (op, dna, yle) need a token boundary on the dotted host.
const fold = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const BRAND_KEYWORDS = [
  ...new Set(
    SCAM_BRANDS.flatMap((b) => [canonBrand(b.key), canonBrand(b.label)]).concat(
      GENERIC_KEYWORDS,
    ),
  ),
].filter((k) => k !== '');

const LONG_KEYWORDS = BRAND_KEYWORDS.filter((k) => k.length >= 4);
const SHORT_KEYWORDS = BRAND_KEYWORDS.filter((k) => k.length < 4).map(
  (k) => new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`),
);

export const hostMatchesBrand = (host: string): boolean => {
  const folded = fold(host);
  const squashed = folded.replace(/[^a-z0-9]/g, '');
  if (LONG_KEYWORDS.some((k) => squashed.includes(k))) {
    return true;
  }
  return SHORT_KEYWORDS.some((re) => re.test(folded));
};

// same squash rule as hostMatchesBrand: article text keeps its spaces
// and punctuation, so 'Danske Bank' must fold to 'danskebank' before
// the long keywords can match; short keywords keep token boundaries
const textMentionsBrand = (text: string): boolean => {
  const folded = fold(text);
  const squashed = folded.replace(/[^a-z0-9]/g, '');
  if (LONG_KEYWORDS.some((k) => squashed.includes(k))) {
    return true;
  }
  return SHORT_KEYWORDS.some((re) => re.test(folded));
};

// --- fetch helper -------------------------------------------------

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 4;

const FETCH_TIMEOUT_MS = 60_000;
const CT_TIMEOUT_MS = 90_000;
const MAX_BYTES_DEFAULT = 4 * 1024 * 1024;
const MAX_BYTES_FEED = 32 * 1024 * 1024;

// The response body, byte-counted against maxBytes: a real fetch
// streams — count as chunks arrive and cancel past the cap instead of
// buffering an unbounded body; a fake without `body` keeps the text()
// path, counted after download (same rule as lists/fetch.ts).
const readBody = async (
  res: { body?: null | ReadableStream<Uint8Array>; text(): Promise<string> },
  maxBytes: number,
): Promise<string> => {
  if (res.body === undefined || res.body === null) {
    const text = await res.text();
    if (Buffer.byteLength(text) > maxBytes) {
      throw new NxdError('failed', 'response too large');
    }
    return text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new NxdError('failed', 'response too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
};

// One https-only fetch with hop-by-hop redirects (every hop must stay
// https; when allowedHost is set every hop — first URL and every
// redirect target — must also stay on that host). Non-2xx is an error.
const fetchText = async (
  ctx: ServerContext,
  url: string,
  opts: { allowedHost?: string; maxBytes?: number; timeoutMs?: number },
): Promise<string> => {
  const fetchFn: DiscoverFetch = ctx.dependencies.discoverFetch ?? fetch;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  const maxBytes = opts.maxBytes ?? MAX_BYTES_DEFAULT;
  let u = url;
  for (let hops = 0; ; hops++) {
    const parsed = new URL(u);
    if (parsed.protocol !== 'https:') {
      throw new NxdError('failed', 'insecure url');
    }
    if (
      opts.allowedHost !== undefined &&
      parsed.hostname !== opts.allowedHost
    ) {
      throw new NxdError('failed', 'off-host url');
    }

    const res = await fetchFn(u, { redirect: 'manual', signal });
    if (REDIRECT_STATUSES.has(res.status) && res.headers !== undefined) {
      const loc = res.headers.get('location');
      if (typeof loc === 'string' && loc !== '') {
        if (hops >= MAX_REDIRECT_HOPS) {
          throw new NxdError('failed', 'too many redirects');
        }
        await res.body?.cancel();
        u = new URL(loc, u).toString();
        continue;
      }
    }

    if (!res.ok) {
      throw new NxdError('failed', `http ${res.status}`);
    }
    if (res.url !== undefined && !res.url.startsWith('https:')) {
      // a fake can still report a url the hop loop never fetched —
      // same refusal as a plaintext hop
      throw new NxdError('failed', 'insecure redirect');
    }
    return readBody(res, maxBytes);
  }
};

// --- source adapters ----------------------------------------------

export interface DiscoveryAdapterOut {
  error?: string;
  flags: { detail: string; key: string }[];
  raws: string[];
}

// crt.sh: one JSON query per brand keyword. Only certificates issued
// in the last 30 days produce candidates — crt.sh returns oldest first,
// so without the recency filter historical noise would eat the cap.
const ctSource = async (ctx: ServerContext): Promise<DiscoveryAdapterOut> => {
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const raws: string[] = [];
  let failures = 0;
  for (const kw of CT_QUERY_KEYWORDS) {
    try {
      const text = await fetchText(
        ctx,
        `https://crt.sh/?q=${encodeURIComponent(kw)}&output=json`,
        { maxBytes: MAX_BYTES_FEED, timeoutMs: CT_TIMEOUT_MS },
      );
      const certs: unknown = JSON.parse(text);
      if (!Array.isArray(certs)) {
        failures++;
        continue;
      }

      const str = (v: unknown): string => (typeof v === 'string' ? v : '');
      const fresh = certs
        .map((c) => {
          const rec = c as Record<string, unknown>;
          const issued = Date.parse(str(rec.not_before));
          return { issued, names: str(rec.name_value) };
        })
        .filter(
          (c) => Number.isFinite(c.issued) && c.issued > nowMs - CT_MAX_AGE_MS,
        )
        .sort((a, b) => b.issued - a.issued);

      for (const cert of fresh) {
        for (const name of cert.names.split(/\s+/)) {
          const host = name.trim().toLowerCase().replace(/^\*\./, '');
          if (isValidDomainName(host) && host.includes(kw)) {
            raws.push(host);
          }
        }
      }
    } catch {
      failures++;
    }
  }

  if (failures === CT_QUERY_KEYWORDS.length) {
    return { error: 'all crt.sh queries failed', flags: [], raws: [] };
  }
  return { flags: [], raws: [...new Set(raws)] };
};

// --- Traficom RSS --------------------------------------------------

interface RssItem {
  link: string;
  pubDateMs: number;
  title: string;
}

const cdata = (value: string): string =>
  value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

const rssTag = (block: string, name: string): string => {
  const m = block.match(
    new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'),
  );
  return m === null ? '' : cdata(m[1]).trim();
};

const parseRssItems = (xml: string): RssItem[] => {
  const items: RssItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const link = rssTag(block, 'link') || rssTag(block, 'guid');
    const pubDateMs = Date.parse(rssTag(block, 'pubDate'));
    if (link !== '' && Number.isFinite(pubDateMs)) {
      items.push({ link, pubDateMs, title: rssTag(block, 'title') });
    }
  }
  return items;
};

const stripTags = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

const URL_RE = /https?:\/\/[^\s"'<>()\]]+/gi;
const DOMAIN_RE =
  /\b(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}\b/g;
const TRAILING_PUNCT = /[.,;:!?)"'»]+$/;

const extractCandidates = (text: string): string[] => {
  const out = new Set<string>();
  for (const m of text.matchAll(URL_RE)) {
    out.add(m[0].replace(TRAILING_PUNCT, ''));
  }
  for (const m of text.matchAll(DOMAIN_RE)) {
    out.add(m[0]);
  }
  return [...out];
};

const traficomSource = async (
  ctx: ServerContext,
): Promise<DiscoveryAdapterOut> => {
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const xml = await fetchText(ctx, TRAFICOM_RSS_URL, {});
  const items = parseRssItems(xml)
    .filter(
      (item) =>
        nowMs - item.pubDateMs <= TRAFICOM_ITEM_MAX_AGE_MS &&
        nowMs - item.pubDateMs >= 0,
    )
    .sort((a, b) => b.pubDateMs - a.pubDateMs);

  const raws: string[] = [];
  const flags: { detail: string; key: string }[] = [];
  let fetched = 0;
  for (const item of items) {
    if (fetched >= MAX_ARTICLES_PER_RUN) {
      break;
    }

    const seen = discoveryGet(ctx, 'item', item.link);
    if (seen !== undefined && nowMs - seen.seenMs < TRAFICOM_ITEM_RECHECK_MS) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(item.link);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== TRAFICOM_HOST) {
      continue;
    }

    fetched++;
    let html: string;
    try {
      html = await fetchText(ctx, item.link, {
        allowedHost: TRAFICOM_HOST,
      });
    } catch {
      continue; // not marked seen — retried on a later run
    }

    const title = scanText(item.title).slice(0, 200);
    const text = stripTags(html);
    raws.push(...extractCandidates(`${title}\n${text}`));

    const folded = fold(`${title}\n${text}`);
    if (
      PHISH_WORDS.some((w) => folded.includes(w)) &&
      !textMentionsBrand(folded) &&
      flags.length < MAX_FLAGS_PER_RUN
    ) {
      flags.push({ detail: title, key: item.link });
    }

    // marked seen only after a successful fetch+parse
    discoveryMark(ctx, 'item', item.link, title, 'traficom');
  }
  return { flags, raws: [...new Set(raws)] };
};

// --- PhishTank verified-online CSV ----------------------------------

// Human-verified phishing URLs that are still online, newest first —
// the .json address currently redirects to a missing file, .csv works.
// Rows are already verified, so urls go straight to raws; the feed
// order is newest-first, so the MAX_RAW_PER_SOURCE slice keeps the
// freshest entries.
const PHISHTANK_CSV_URL = 'https://data.phishtank.com/data/online-valid.csv';

// the url is the second CSV field; quoted fields may hold commas and
// doubled quotes — the feed quotes only the trailing target column
// today, but the parse does not rely on that
const CSV_URL_RE = /^[^,]*,("(?:[^"]|"")*"|[^,]*),/;

const csvUrl = (line: string): string => {
  const field = line.match(CSV_URL_RE)?.[1] ?? '';
  return field.startsWith('"') ? field.slice(1, -1).replace(/""/g, '"') : field;
};

const phishtankSource = async (
  ctx: ServerContext,
): Promise<DiscoveryAdapterOut> => {
  const text = await fetchText(ctx, PHISHTANK_CSV_URL, {
    maxBytes: MAX_BYTES_FEED,
  });
  const raws: string[] = [];
  for (const line of text.split('\n')) {
    const url = csvUrl(line);
    if (url.includes('://')) {
      raws.push(url);
    }
  }
  return { flags: [], raws: [...new Set(raws)] };
};

const ADAPTERS: Record<
  DiscoverySource,
  (ctx: ServerContext) => Promise<DiscoveryAdapterOut>
> = {
  ct: ctSource,
  phishtank: phishtankSource,
  traficom: traficomSource,
};

// --- orchestration -------------------------------------------------

export interface DiscoverySourceSummary {
  error: string;
  flagged: number;
  invalid: number;
  matched: number;
  raw: number;
  results: Record<string, number>;
  skipped: boolean;
  source: DiscoverySource;
  submitted: number;
}

export interface DiscoveryResult {
  sources: DiscoverySourceSummary[];
}

const collectCandidates = async (
  ctx: ServerContext,
  source: DiscoverySource,
  raws: string[],
): Promise<{
  invalid: number;
  matched: number;
  results: Record<string, number>;
  submitted: number;
}> => {
  const results: Record<string, number> = {};
  const bump = (kind: string): void => {
    results[kind] = (results[kind] ?? 0) + 1;
  };
  let invalid = 0;
  let matched = 0;
  let submitted = 0;

  for (const raw of raws.slice(0, MAX_RAW_PER_SOURCE)) {
    let host: string;
    try {
      host = canonicalizeScanHost(raw);
    } catch {
      invalid++;
      continue;
    }

    if (officialScanHost(host)) {
      bump('official');
      continue;
    }
    if (!hostMatchesBrand(host)) {
      bump('noBrand');
      continue;
    }

    matched++;
    const result = await submitBackgroundScan(ctx, host, source);
    bump(result.kind);
    if (result.kind === 'queued') {
      submitted++;
    }
  }
  return { invalid, matched, results, submitted };
};

// Run the selected sources (default: all). Per-source min interval,
// per-source try/catch — one failed source never stops the others.
// The source run is marked only on success so failures retry next run.
export const runDiscovery = async (
  ctx: ServerContext,
  sources: readonly DiscoverySource[] = DISCOVERY_SOURCES,
): Promise<DiscoveryResult> => {
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const summaries: DiscoverySourceSummary[] = [];
  for (const source of sources) {
    const empty: DiscoverySourceSummary = {
      error: '',
      flagged: 0,
      invalid: 0,
      matched: 0,
      raw: 0,
      results: {},
      skipped: false,
      source,
      submitted: 0,
    };

    const minInterval = SOURCE_MIN_INTERVAL_MS[source];
    if (minInterval > 0) {
      const last = discoveryGet(ctx, 'source', source);
      if (last !== undefined && nowMs - last.seenMs < minInterval) {
        summaries.push({ ...empty, skipped: true });
        continue;
      }
    }

    try {
      const out = await ADAPTERS[source](ctx);
      if (out.error !== undefined) {
        summaries.push({ ...empty, error: out.error });
        continue;
      }

      for (const flag of out.flags) {
        discoveryMark(ctx, 'flag', flag.key, flag.detail, source);
      }

      const collected = await collectCandidates(ctx, source, out.raws);
      discoveryMark(ctx, 'source', source, '', source);
      discoveryPrune(ctx);
      summaries.push({
        ...empty,
        error: '',
        flagged: out.flags.length,
        invalid: collected.invalid,
        matched: collected.matched,
        raw: out.raws.length,
        results: collected.results,
        submitted: collected.submitted,
      });
    } catch (err) {
      summaries.push({
        ...empty,
        error: errorText(err).split('\n', 1)[0] ?? 'failed',
      });
    }
  }
  return { sources: summaries };
};
