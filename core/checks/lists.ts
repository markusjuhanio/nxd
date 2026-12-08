// core/checks/lists.ts — the Lists row value for check/details:
// per-source fetch state classified as failed (last_error set), stale
// (last_ok missing or older than 12 h) or ok, plus the live
// blocklist.cdb's unique record count. A missing store reads as null.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { readCdbRecordCount } from '../cdb/read.ts';
import { readStore } from '../store/db.ts';
import { listListSourceRows } from '../store/tables/lists.ts';

export interface ListSourcesStatus {
  ageSec: number | null; // nowSeconds − oldest positive last_ok; null when never fetched
  bad: number; // rows failed or stale (a row can be both)
  domains: number | null; // unique records in the live current/blocklist.cdb
  failed: number; // last_error != ''
  ok: number; // neither failed nor stale
  stale: number; // last_ok missing or older than 12 h
  total: number;
}

const STALE_SECONDS = 12 * 3600;

export const readListSourcesStatus = (
  context: ServerContext,
  nowSeconds: number,
): ListSourcesStatus | null => {
  return readStore(context.dataDb, (db) => {
    const rows = listListSourceRows(db);
    let oldestFetchAgeSeconds: number | null = null;
    let badRowCount = 0;
    let failed = 0;
    let stale = 0;
    for (const sourceRow of rows) {
      const hasFailure = sourceRow.lastError !== '';
      const lastFetchSeconds = Number(sourceRow.lastOk);
      const hasSuccessfulFetch =
        Number.isFinite(lastFetchSeconds) && lastFetchSeconds > 0;
      const isStale =
        !hasSuccessfulFetch || nowSeconds - lastFetchSeconds > STALE_SECONDS;
      if (hasFailure) {
        failed++;
      }
      if (isStale) {
        stale++;
      }
      if (hasFailure || isStale) {
        badRowCount++;
      }
      if (
        hasSuccessfulFetch &&
        (oldestFetchAgeSeconds === null ||
          nowSeconds - lastFetchSeconds > oldestFetchAgeSeconds)
      ) {
        oldestFetchAgeSeconds = nowSeconds - lastFetchSeconds;
      }
    }

    return {
      ageSec: oldestFetchAgeSeconds,
      bad: badRowCount,
      // the live bundle's unique names — what dnsdist enforces, not
      // the lists' summed entries; null when the cdb is not there
      domains: readCdbRecordCount(
        join(context.bundleDir, 'current', 'blocklist.cdb'),
      ),
      failed,
      ok: rows.length - badRowCount,
      stale,
      total: rows.length,
    };
  });
};
