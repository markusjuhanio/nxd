// core/checks/lists.ts — the Lists row value for check/details
// (roadmap 2b stage C2-3): the lists table's per-row
// last_ok/name_count/last_error, classified like the old gravity-age
// check — failed when last_error is set, stale when last_ok is
// missing ('0') or older than 12 h; `domains` is the live
// current/blocklist.cdb's unique record count (cdbRecordCount — the
// raw per-list sum double-counted overlap, owner 2026-11-22). A
// missing store reads as null (renders 'unknown') like the other
// store readers; an empty table is bad (the post-import expectation
// is rows).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { cdbRecordCount } from '../cdb/read.ts';
import { fmtF } from '../pure/format.ts';
import { listListRows, readStore } from '../store/db.ts';

export interface ListsStatus {
  ageSec: number | null; // nowSec − oldest positive last_ok; null when never fetched
  bad: number; // rows failed or stale (a row can be both)
  domains: number | null; // unique records in the live current/blocklist.cdb
  failed: number; // last_error != ''
  ok: number; // neither failed nor stale
  stale: number; // last_ok missing or older than 12 h
  total: number;
}

const STALE_SEC = 12 * 3600;

export const listsStatus = (
  ctx: ServerContext,
  nowSec: number,
): ListsStatus | null => {
  return readStore(ctx.dataDb, (db) => {
    const rows = listListRows(db);
    let ageSec: number | null = null;
    let bad = 0;
    let failed = 0;
    let stale = 0;
    for (const r of rows) {
      const f = r.lastError !== '';
      const t = Number(r.lastOk);
      const okFetch = Number.isFinite(t) && t > 0;
      const s = !okFetch || nowSec - t > STALE_SEC;
      if (f) {
        failed++;
      }
      if (s) {
        stale++;
      }
      if (f || s) {
        bad++;
      }
      if (okFetch && (ageSec === null || nowSec - t > ageSec)) {
        ageSec = nowSec - t;
      }
    }
    return {
      ageSec,
      bad,
      // the live bundle's unique names — what dnsdist enforces, not
      // the lists' summed entries; null when the cdb is not there
      domains: cdbRecordCount(join(ctx.bundleDir, 'current', 'blocklist.cdb')),
      failed,
      ok: rows.length - bad,
      stale,
      total: rows.length,
    };
  });
};

// The whole `Lists` row value — check-all and check-details share it.
export const listsRowText = (lists: ListsStatus | null): string => {
  if (lists === null) {
    return 'unknown';
  }
  const age =
    lists.ageSec === null
      ? 'unknown'
      : `${Math.trunc(lists.ageSec / 3600)}h ago`;
  const domains =
    lists.domains === null
      ? ''
      : `${fmtF(lists.domains / 1000000, 1)}M domains · `;
  return (
    `${age} · ${domains}fetch ${lists.ok}/${lists.total}` +
    (lists.failed > 0 ? ` · ${lists.failed} failed` : '') +
    (lists.stale > 0 ? ` · ${lists.stale} stale` : '')
  );
};
