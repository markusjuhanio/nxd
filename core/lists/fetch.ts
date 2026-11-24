// core/lists/fetch.ts — the blocklist fetcher (roadmap 2b
// stage A task A3): the run starts by syncing the lists table from
// the source catalog (LIST_SOURCES; C2-1 — the lists-import apply
// step is gone), then every lists row is downloaded to
// ctx.listsDir/listFileName(url) — file:// urls read the deployed
// file under ctx.listsSrcDir only, anything else goes through fetch
// (120 s timeout, redirects followed). A fetched file replaces the
// previous one atomically, and only when content changed. A fetch or
// read error, a fetched list with zero name-shaped lines (an empty
// file:// list is legitimate — the repo owns it), or a >50 % shrink
// vs the stored name_count keeps the last good file and records
// last_error;
// success stamps last_ok/name_count and clears last_error. The
// status updates land in one writeStore transaction; orphan *.txt
// files whose url is gone from the table are removed. The run ends
// with a blocklist.cdb rebuild (roadmap 2b A4): the fetch just changed
// the input files, so the bundle refresh is part of the same command —
// a failed rebuild exits non-zero but the fetched data stays
// committed.
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import type { BundleResult } from '../cdb/bundle.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { BlocklistStats } from './blocklist.ts';

import { validDomain } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, readIfExists } from '../runtime/fsx.ts';
import {
  listListRows,
  openStore,
  readStore,
  setListStatus,
  syncListRows,
} from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { LIST_SOURCES, listFileName } from './sources.ts';

// minimal fetch surface — tests inject a fake; global fetch satisfies
// it (same pattern as update-check's UpdateFetch). `url` (undici's
// final URL after redirects) and `body` (the byte stream) are optional
// — a fake without them keeps the old text() path.
export interface ListFetch {
  (
    url: string,
    init?: { signal?: AbortSignal },
  ): Promise<{
    body?: null | ReadableStream<Uint8Array>;
    ok: boolean;
    status: number;
    text(): Promise<string>;
    url?: string;
  }>;
}

export interface ListUpdateRow {
  error: string | null;
  names: number;
  url: string;
}

export interface ListUpdateResult {
  // the A4 blocklist refresh — null only when the lists table is empty
  // (nothing fetched, nothing rebuilt)
  bundle: (BlocklistStats & BundleResult) | null;
  rows: ListUpdateRow[];
}

// Health signal only — a line counts when it carries a blockable
// name: an adblock `||name^` entry (@@ exceptions excluded), a hosts
// `ip name` pair, or a bare `name`. Comment/header lines (!, #, ;,
// [) never count. The strict normalize/merge is A4's job.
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
      name = l.slice(2, end === -1 ? undefined : end);
    } else {
      const f = l.split(/\s+/);
      name =
        /^[0-9a-fA-F.:]+$/.test(f[0] ?? '') && f.length > 1
          ? (f[1] ?? '')
          : (f[0] ?? '');
    }
    if (validDomain(name)) {
      n++;
    }
  }
  return n;
};

const FETCH_TIMEOUT_MS = 120_000;

// one list's download cap — still buffered in memory (plan Limits),
// but an unbounded response can no longer fill it
const MAX_LIST_BYTES = 128 * 1024 * 1024;

// The response body, byte-counted against maxBytes: a real fetch
// streams — count as chunks arrive and cancel past the cap instead of
// buffering an unbounded body; a fake without `body` keeps the old
// text() path, counted after download.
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

// file:// reads stay inside ctx.listsSrcDir — the only legitimate
// local lists are the deployed ones (core/lists/custom/ →
// /opt/nxd/dns/lists). A url anywhere else is refused.
const readLocalList = (ctx: ServerContext, url: string): string | null => {
  const p = url.slice('file://'.length);
  const dir = `${ctx.listsSrcDir}/`;
  if (!p.startsWith(dir) || p.slice(dir.length).includes('/')) {
    return null;
  }
  return readIfExists(p);
};

export const listsUpdate = async (
  ctx: ServerContext,
): Promise<ListUpdateResult> => {
  // C2-1 — the lists table mirrors the catalog: sync first (audited,
  // only when the url→category map differs) so a new LIST_SOURCES
  // entry is fetched in this same run
  const sources = ctx.listSources ?? LIST_SOURCES;
  const current = readStore(ctx.dataDb, (db) => listListRows(db));
  if (
    current === null ||
    current.length !== sources.size ||
    current.some((r) => sources.get(r.url) !== r.category)
  ) {
    await writeStore(
      ctx,
      (db) => {
        syncListRows(db, sources);
      },
      { audit: 'lists-update catalog' },
    );
  }
  const rows = readStore(ctx.dataDb, (db) => listListRows(db));
  if (rows === null || rows.length === 0) {
    return { bundle: null, rows: [] };
  }
  const fetchFn: ListFetch = ctx.listFetch ?? fetch;
  const maxBytes = ctx.listMaxBytes ?? MAX_LIST_BYTES;
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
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
        const res = await fetchFn(row.url, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          error = `http ${res.status}`;
        } else if (res.url !== undefined && !res.url.startsWith('https:')) {
          // undici reports the final URL after redirects — a downgrade
          // off https is refused; a fake without url skips the check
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
      } else if (row.nameCount > 0 && names * 2 < row.nameCount) {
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
        setListStatus(db, url, st);
      }
      return undefined;
    },
    { audit: 'lists-update' },
  );
  // orphan sweep: a *.txt whose url left the table goes away (url →
  // name is a pure function, so every wanted name is derivable)
  const wanted = new Set(rows.map((r) => listFileName(r.url)));
  for (const f of readdirSync(ctx.listsDir)) {
    if (f.endsWith('.txt') && !wanted.has(f)) {
      try {
        unlinkSync(join(ctx.listsDir, f));
      } catch {
        /* leave it — next run retries */
      }
    }
  }
  // A4: the fetched files are blocklist.cdb's input — rebuild it on
  // every non-empty run; identical input comes back `unchanged`
  const db = openStore(ctx.dataDb);
  try {
    const bundle = await publishBlocklistCdb(ctx, db);
    return { bundle, rows: results };
  } finally {
    db.close();
  }
};
