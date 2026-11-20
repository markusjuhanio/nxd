// core/checks/lists.ts — the fetcher status behind check/details'
// `Lists` row suffix (roadmap 2b stage A task A3): the lists table's
// per-row last_ok/name_count/last_error, classified like the
// gravity-age check — failed when last_error is set, stale when
// last_ok is missing ('0') or older than 12 h. A missing store reads
// as null (no suffix) like the other store readers; an empty table
// is bad (the post-import expectation is rows).
import type { ServerContext } from '../runtime/context.ts';

import { listListRows, readStore } from '../store/db.ts';

export interface ListsStatus {
  bad: number; // rows failed or stale (a row can be both)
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
    let failed = 0;
    let stale = 0;
    let bad = 0;
    for (const r of rows) {
      const f = r.lastError !== '';
      const t = Number(r.lastOk);
      const s = !Number.isFinite(t) || t <= 0 || nowSec - t > STALE_SEC;
      if (f) {
        failed++;
      }
      if (s) {
        stale++;
      }
      if (f || s) {
        bad++;
      }
    }
    return { bad, failed, ok: rows.length - bad, stale, total: rows.length };
  });
};
