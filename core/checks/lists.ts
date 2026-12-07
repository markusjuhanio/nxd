// core/checks/lists.ts — the Lists row value for check/details: the
// lists table's per-row last_ok/name_count/last_error, classified —
// failed when last_error is set, stale when last_ok is missing ('0')
// or older than 12 h; `domains` is the live current/blocklist.cdb's
// unique record count (readCdbRecordCount — the raw per-list sum would
// double-count overlap). A missing store reads as null (renders
// 'unknown') like the other store readers; an empty table is bad
// (rows are expected).
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { readCdbRecordCount } from '../cdb/read.ts';
import { listListSourceRows } from '../store/catalog.ts';
import { readStore } from '../store/db.ts';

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
    const rows = listListSourceRows(db);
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
      domains: readCdbRecordCount(
        join(ctx.bundleDir, 'current', 'blocklist.cdb'),
      ),
      failed,
      ok: rows.length - bad,
      stale,
      total: rows.length,
    };
  });
};
