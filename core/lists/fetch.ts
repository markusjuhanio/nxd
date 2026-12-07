// core/lists/fetch.ts — the blocklist fetcher. A run starts by
// syncing the lists table from the source catalog (LIST_SOURCES),
// then every lists row is downloaded to ctx.listsDir/listFileName(url).
// A file:// url reads the deployed file under ctx.listsSrcDir only,
// and only a regular file, not a link; anything else goes through
// fetch with a 120 s timeout, redirects followed hop by hop — every
// hop must stay on https.
//
// A fetched file replaces the previous one atomically, and only when
// the content changed. A fetch or read error, a fetched list with
// zero name-shaped lines (an empty file:// list is legitimate — the
// repo owns it), or a fetched list under a third of the stored
// name_count keeps the last good file and records last_error;
// file:// lists skip the shrink guard because the repo owns their
// size. Success stamps last_ok and name_count and clears last_error.
// The status updates land in one writeStore transaction; orphan
// *.txt files whose url is gone from the table are removed.
//
// The run ends with a blocklist.cdb rebuild: the fetch just changed
// the input files, so the bundle refresh is part of the same command.
// A failed rebuild exits non-zero, but the fetched data stays
// committed.
import { lstatSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import type { BundleResult } from '../cdb/bundle.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { BlocklistStats } from './blocklist.ts';

import { isValidDomainName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, readIfExists } from '../runtime/fsx.ts';
import {
  listListSourceRows,
  syncListSourceRows,
  updateListSourceStatus,
} from '../store/catalog.ts';
import { openStore, readStore } from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { LIST_SOURCES, listFileName } from './sources.ts';

// The minimal fetch surface this module needs — tests inject a fake,
// the global fetch satisfies it (same pattern as update-check's
// UpdateFetch). `url` (undici's final URL after redirects), `body`
// (the byte stream) and `headers` (read to walk redirect hops) are
// optional — a fake without them uses the text() fallback.
export interface ListFetchResponse {
  body?: null | ReadableStream<Uint8Array>;
  headers?: { get(name: string): string | null };
  ok: boolean;
  status: number;
  text(): Promise<string>;
  url?: string;
}

export interface ListFetch {
  (
    url: string,
    init?: { redirect?: 'manual'; signal?: AbortSignal },
  ): Promise<ListFetchResponse>;
}

export interface ListUpdateRow {
  error: string | null;
  names: number;
  url: string;
}

export interface ListUpdateResult {
  // the blocklist refresh — null only when the lists table is empty
  // (nothing fetched, nothing rebuilt)
  bundle: (BlocklistStats & BundleResult) | null;
  rows: ListUpdateRow[];
}

// A health signal only — a line counts when it carries a blockable
// name: an adblock `||name^` entry (a `||` line without `^` is
// dropped like parseListLine does, and @@ exceptions are excluded),
// a hosts `ip name` pair, or a bare `name`. Comment and header lines
// (!, #, ;, [) never count. The strict normalize and merge is the
// generator's job.
export const countListNames = (text: string): number => {
  let n = 0;
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (l === '' || l.startsWith('!') || l.startsWith('#')) {
      continue;
    }
    if (l.startsWith(';') || l.startsWith('[') || l.startsWith('@@')) {
      continue;
    }

    let name: string;
    if (l.startsWith('||')) {
      const end = l.indexOf('^', 2);
      // parseListLine emits no rule for a || line without the ^
      // terminator — counting it here would pass the health guards
      // while the generator emits nothing for the list
      if (end === -1) {
        continue;
      }
      name = l.slice(2, end);
    } else {
      const f = l.split(/\s+/);
      name =
        /^[0-9a-fA-F.:]+$/.test(f[0] ?? '') && f.length > 1
          ? (f[1] ?? '')
          : (f[0] ?? '');
    }

    if (isValidDomainName(name)) {
      n++;
    }
  }
  return n;
};

const FETCH_TIMEOUT_MS = 120_000;

// One list's download cap. The body is still buffered in memory,
// but an unbounded response can no longer fill it.
const MAX_LIST_BYTES = 128 * 1024 * 1024;

// Reads the response body, counting bytes against maxBytes. A real
// fetch streams — count the chunks as they arrive and cancel past
// the cap instead of buffering an unbounded body. A fake without
// `body` uses the text() fallback, counted after the download.
const readListBody = async (
  res: {
    body?: null | ReadableStream<Uint8Array>;
    text(): Promise<string>;
  },
  maxBytes: number,
): Promise<string> => {
  if (res.body === undefined || res.body === null) {
    const text = await res.text();
    if (Buffer.byteLength(text) > maxBytes) {
      throw new NxdError('failed', 'list too large');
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
      throw new NxdError('failed', 'list too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
};

// Redirects are walked one hop at a time — res.url only reports the
// last hop, so a https → http → https chain would pass undetected.
// Every requested url (the list url and each resolved Location) must
// stay on https; a 3xx without Location falls through to `http <s>`.
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 8;

const fetchList = async (
  fetchFn: ListFetch,
  url: string,
): Promise<ListFetchResponse> => {
  let u = url;
  // one signal for the whole chain — a fresh timeout per hop would let
  // a slow redirector hold a list fetch ~9 × 120 s
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  for (let hops = 0; ; hops++) {
    if (!u.startsWith('https:')) {
      throw new NxdError('failed', 'insecure redirect');
    }
    const res = await fetchFn(u, { redirect: 'manual', signal });
    if (!REDIRECT_STATUSES.has(res.status) || res.headers === undefined) {
      return res;
    }
    const loc = res.headers.get('location');
    if (typeof loc !== 'string') {
      return res;
    }
    if (hops >= MAX_REDIRECT_HOPS) {
      throw new NxdError('failed', 'too many redirects');
    }
    await res.body?.cancel();
    u = new URL(loc, u).toString();
  }
};

// file:// reads stay inside ctx.listsSrcDir — the only legitimate
// local lists are the deployed ones (core/lists/custom/ →
// /opt/nxd/dns/lists). A url anywhere else is refused.
const readLocalList = (ctx: ServerContext, url: string): string | null => {
  const p = url.slice('file://'.length);
  const dir = `${ctx.listsSrcDir}/`;
  if (!p.startsWith(dir) || p.slice(dir.length).includes('/')) {
    return null;
  }

  // a symlink inside listsSrcDir would read outside it — lstat the
  // final component and take only a regular file
  try {
    if (!lstatSync(p).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return readIfExists(p);
};

export const listsUpdate = async (
  ctx: ServerContext,
): Promise<ListUpdateResult> => {
  // the lists table mirrors the catalog: sync first (audited,
  // only when the url→category map differs) so a new LIST_SOURCES
  // entry is fetched in this same run
  const sources = ctx.dependencies.listSources ?? LIST_SOURCES;
  const current = readStore(ctx.dataDb, (db) => listListSourceRows(db));
  if (
    current === null ||
    current.length !== sources.size ||
    current.some((r) => sources.get(r.url) !== r.category)
  ) {
    await writeStore(
      ctx,
      (db) => {
        syncListSourceRows(db, sources);
      },
      { audit: 'lists-update catalog' },
    );
  }

  const rows = readStore(ctx.dataDb, (db) => listListSourceRows(db));
  if (rows === null || rows.length === 0) {
    return { bundle: null, rows: [] };
  }

  const fetchFn: ListFetch = ctx.dependencies.listFetch ?? fetch;
  const maxBytes = ctx.dependencies.listMaxBytes ?? MAX_LIST_BYTES;
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  mkdirSync(ctx.listsDir, { mode: 0o755, recursive: true });

  const results: ListUpdateRow[] = [];
  const status = new Map<
    string,
    { lastError: string; lastOk: string; nameCount: number }
  >();
  for (const row of rows) {
    let text: string | null = null;
    let error: string | null = null;
    const local = row.url.startsWith('file://');
    if (local) {
      text = readLocalList(ctx, row.url);
      if (text === null) {
        error = 'local file unreadable';
      }
    } else {
      try {
        const res = await fetchList(fetchFn, row.url);
        if (!res.ok) {
          error = `http ${res.status}`;
        } else if (res.url !== undefined && !res.url.startsWith('https:')) {
          // a fake can still report a url the hop loop never fetched —
          // same refusal as a plaintext hop
          error = 'insecure redirect';
        } else {
          text = await readListBody(res, maxBytes);
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    }

    let names = 0;
    if (error === null && text !== null) {
      names = countListNames(text);
      if (names === 0 && !local) {
        error = 'no names in list';
      } else if (!local && row.nameCount > 0 && names * 3 < row.nameCount) {
        error = `list shrunk ${row.nameCount} → ${names}`;
      }
    }

    if (error !== null) {
      // keep the last good file; only the error lands in the row
      status.set(row.url, {
        lastError: error,
        lastOk: row.lastOk,
        nameCount: row.nameCount,
      });
      results.push({ error, names: 0, url: row.url });
      continue;
    }

    const dest = join(ctx.listsDir, listFileName(row.url));
    if (readIfExists(dest) !== text) {
      atomicWrite(dest, text ?? '', 0o644);
    }

    status.set(row.url, {
      lastError: '',
      lastOk: String(nowSec),
      nameCount: names,
    });
    results.push({ error: null, names, url: row.url });
  }

  // one audited transaction for every row's new status
  await writeStore(
    ctx,
    (db) => {
      for (const [url, st] of status) {
        updateListSourceStatus(db, url, st);
      }
      return undefined;
    },
    { audit: 'lists-update' },
  );

  // orphan sweep: a *.txt whose url left the table goes away (the
  // url → file name mapping is a pure function, so every wanted name
  // is derivable)
  const wanted = new Set(rows.map((r) => listFileName(r.url)));
  for (const f of readdirSync(ctx.listsDir)) {
    if (f.endsWith('.txt') && !wanted.has(f)) {
      try {
        unlinkSync(join(ctx.listsDir, f));
      } catch {
        /* leave it — the next run retries */
      }
    }
  }

  // the fetched files are blocklist.cdb's input — rebuild it on
  // every non-empty run; identical input comes back `unchanged`
  const db = openStore(ctx.dataDb);
  try {
    const bundle = await publishBlocklistCdb(ctx, db);
    return { bundle, rows: results };
  } finally {
    db.close();
  }
};
