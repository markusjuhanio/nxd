// core/lists/fetch.ts — the blocklist fetcher. A run starts by syncing the
// lists table from the source catalog (LIST_SOURCES), then every lists row is
// downloaded to listsDir/buildListFileName(url). A file:// URL reads the
// deployed file under the lists source directory only, and only a regular
// file, not a link. Other URLs go through fetch with a 120-second timeout and
// redirects followed one hop at a time; every hop must stay on https.
//
// A fetched file replaces the previous one atomically, and only when the
// content changed. A fetch or read error, a fetched list with zero name-shaped
// lines (an empty file:// list is legitimate because the repository owns it),
// or a fetched list under a third of the stored name_count keeps the last good
// file and records last_error. file:// lists skip the shrink guard because the
// repository owns their size. Success stamps last_ok and name_count and clears
// last_error. The status updates land in one writeStore transaction, and
// orphan *.txt files whose URL is gone from the table are removed.
//
// The run ends with a blocklist.cdb rebuild because the fetch just changed the
// input files, so the bundle refresh is part of the same command. A failed
// rebuild exits non-zero, but the fetched data stays committed.
import { lstatSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import type { BundleResult } from '../cdb/bundle.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { BlocklistStats } from './blocklist.ts';

import { isValidDomainName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, readIfExists } from '../runtime/fsx.ts';
import { openStore, readStore } from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import {
  listListSourceRows,
  syncListSourceRows,
  updateListSourceStatus,
} from '../store/tables/lists.ts';
import { buildListFileName, LIST_SOURCES } from './sources.ts';

// The minimal fetch surface this module needs — tests inject a fake and the
// global fetch satisfies it (the same pattern as update-check's UpdateCheckFetch).
// `url` (the final URL after redirects), `body` (the byte stream) and
// `headers` (read to walk redirect hops) are optional; a fake without them
// uses the text() fallback.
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
  // The blocklist refresh — null only when the lists table is empty
  // (nothing fetched, nothing rebuilt).
  bundle: (BlocklistStats & BundleResult) | null;
  rows: ListUpdateRow[];
}

// A health signal only: a line counts when it carries a blockable name. An
// adblock `||name^` entry counts (a `||` line without `^` is dropped like
// parseListLine does, and @@ exceptions are excluded), a hosts `ip name` pair
// counts, and a bare `name` counts. Comment and header lines (!, #, ;, [)
// never count. The strict normalize and merge is the generator's job.
export const countListNames = (text: string): number => {
  let count = 0;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (
      line === '' ||
      line.startsWith('!') ||
      line.startsWith('#') ||
      line.startsWith(';') ||
      line.startsWith('[') ||
      line.startsWith('@@')
    ) {
      continue;
    }

    let name: string;
    if (line.startsWith('||')) {
      const terminatorIndex = line.indexOf('^', 2);
      // parseListLine emits no rule for a || line without the ^ terminator.
      // Counting it here would pass the health guards while the generator
      // emits nothing for the list.
      if (terminatorIndex === -1) {
        continue;
      }
      name = line.slice(2, terminatorIndex);
    } else {
      const fields = line.split(/\s+/);
      name =
        /^[0-9a-fA-F.:]+$/.test(fields[0] ?? '') && fields.length > 1
          ? (fields[1] ?? '')
          : (fields[0] ?? '');
    }

    if (isValidDomainName(name)) {
      count++;
    }
  }
  return count;
};

const FETCH_TIMEOUT_MILLISECONDS = 120_000;

// One list's download cap. The body is still buffered in memory, but an
// unbounded response can no longer fill it.
const MAX_LIST_BYTES = 128 * 1024 * 1024;

// Read the response body while counting bytes against maximumBytes. A real
// fetch streams, so count chunks as they arrive and cancel past the cap
// instead of buffering an unbounded body. A fake without `body` uses the
// text() fallback, counted after the download.
const readListBody = async (
  response: {
    body?: null | ReadableStream<Uint8Array>;
    text(): Promise<string>;
  },
  maximumBytes: number,
): Promise<string> => {
  if (response.body === undefined || response.body === null) {
    const text = await response.text();
    if (Buffer.byteLength(text) > maximumBytes) {
      throw new NxdError('failed', 'list too large');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.byteLength;
    if (totalBytes > maximumBytes) {
      await reader.cancel();
      throw new NxdError('failed', 'list too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
};

// Redirects are walked one hop at a time because res.url only reports the
// last hop, so an https → http → https chain would pass undetected. Every
// requested URL (the list URL and each resolved Location) must stay on https;
// a 3xx without Location falls through as `http <status>`.
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 8;

const fetchListWithRedirects = async (
  fetcher: ListFetch,
  url: string,
): Promise<ListFetchResponse> => {
  let currentUrl = url;
  // Use one signal for the whole chain; a fresh timeout per hop would let a
  // slow redirector hold a list fetch for about nine times the timeout.
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MILLISECONDS);
  for (let hops = 0; ; hops++) {
    if (!currentUrl.startsWith('https:')) {
      throw new NxdError('failed', 'insecure redirect');
    }
    const response = await fetcher(currentUrl, {
      redirect: 'manual',
      signal,
    });
    if (
      !REDIRECT_STATUSES.has(response.status) ||
      response.headers === undefined
    ) {
      return response;
    }
    const location = response.headers.get('location');
    if (typeof location !== 'string') {
      return response;
    }
    if (hops >= MAX_REDIRECT_HOPS) {
      throw new NxdError('failed', 'too many redirects');
    }
    await response.body?.cancel();
    currentUrl = new URL(location, currentUrl).toString();
  }
};

// file:// reads stay inside the lists source directory. The only legitimate
// local lists are the deployed ones (core/lists/custom/ →
// /opt/nxd/dns/lists). A URL anywhere else is refused.
const readLocalListFile = (
  context: ServerContext,
  url: string,
): string | null => {
  const localPath = url.slice('file://'.length);
  const sourceDirectory = `${context.listsSrcDir}/`;
  if (
    !localPath.startsWith(sourceDirectory) ||
    localPath.slice(sourceDirectory.length).includes('/')
  ) {
    return null;
  }

  // A symlink inside the source directory would read outside it, so check the
  // final component with lstat and accept only a regular file.
  try {
    if (!lstatSync(localPath).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return readIfExists(localPath);
};

export const updateLists = async (
  context: ServerContext,
): Promise<ListUpdateResult> => {
  // The lists table mirrors the catalog: sync first (audited, only when the
  // url→category map differs) so a new LIST_SOURCES entry is fetched in this
  // same run.
  const sources = context.dependencies.listSources ?? LIST_SOURCES;
  const currentRows = readStore(context.dataDb, (db) => listListSourceRows(db));
  if (
    currentRows === null ||
    currentRows.length !== sources.size ||
    currentRows.some((row) => sources.get(row.url) !== row.category)
  ) {
    await writeStore(
      context,
      (db) => {
        syncListSourceRows(db, sources);
      },
      { audit: 'lists-update catalog' },
    );
  }

  const sourceRows = readStore(context.dataDb, (db) => listListSourceRows(db));
  if (sourceRows === null || sourceRows.length === 0) {
    return { bundle: null, rows: [] };
  }

  const fetcher: ListFetch = context.dependencies.listFetch ?? fetch;
  const maximumBytes = context.dependencies.listMaxBytes ?? MAX_LIST_BYTES;
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  mkdirSync(context.listsDir, { mode: 0o755, recursive: true });

  const updateRows: ListUpdateRow[] = [];
  const statusByUrl = new Map<
    string,
    { lastError: string; lastOk: string; nameCount: number }
  >();
  for (const row of sourceRows) {
    let listText: string | null = null;
    let error: string | null = null;
    const isLocalList = row.url.startsWith('file://');
    if (isLocalList) {
      listText = readLocalListFile(context, row.url);
      if (listText === null) {
        error = 'local file unreadable';
      }
    } else {
      try {
        const response = await fetchListWithRedirects(fetcher, row.url);
        if (!response.ok) {
          error = `http ${response.status}`;
        } else if (
          response.url !== undefined &&
          !response.url.startsWith('https:')
        ) {
          // A fake can still report a URL the hop loop never fetched; apply
          // the same refusal as a plaintext hop.
          error = 'insecure redirect';
        } else {
          listText = await readListBody(response, maximumBytes);
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    }

    let nameCount = 0;
    if (error === null && listText !== null) {
      nameCount = countListNames(listText);
      if (nameCount === 0 && !isLocalList) {
        error = 'no names in list';
      } else if (
        !isLocalList &&
        row.nameCount > 0 &&
        nameCount * 3 < row.nameCount
      ) {
        error = `list shrunk ${row.nameCount} → ${nameCount}`;
      }
    }

    if (error !== null) {
      // Keep the last good file; only the error lands in the row.
      statusByUrl.set(row.url, {
        lastError: error,
        lastOk: row.lastOk,
        nameCount: row.nameCount,
      });
      updateRows.push({ error, names: 0, url: row.url });
      continue;
    }

    const destinationPath = join(context.listsDir, buildListFileName(row.url));
    if (readIfExists(destinationPath) !== listText) {
      atomicWrite(destinationPath, listText ?? '', 0o644);
    }

    statusByUrl.set(row.url, {
      lastError: '',
      lastOk: String(nowSeconds),
      nameCount,
    });
    updateRows.push({ error: null, names: nameCount, url: row.url });
  }

  // One audited transaction for every row's new status.
  await writeStore(
    context,
    (db) => {
      for (const [url, listStatus] of statusByUrl) {
        updateListSourceStatus(db, url, listStatus);
      }
      return undefined;
    },
    { audit: 'lists-update' },
  );

  // Orphan sweep: a *.txt whose URL left the table goes away. The URL → file
  // name mapping is a pure function, so every wanted name is derivable.
  const wantedFileNames = new Set(
    sourceRows.map((row) => buildListFileName(row.url)),
  );
  for (const fileName of readdirSync(context.listsDir)) {
    if (fileName.endsWith('.txt') && !wantedFileNames.has(fileName)) {
      try {
        unlinkSync(join(context.listsDir, fileName));
      } catch {
        /* Leave it; the next run retries. */
      }
    }
  }

  // The fetched files are blocklist.cdb's input, so rebuild it on every
  // non-empty run; identical input comes back `unchanged`.
  const db = openStore(context.dataDb);
  try {
    const bundle = await publishBlocklistCdb(context, db);
    return { bundle, rows: updateRows };
  } finally {
    db.close();
  }
};
