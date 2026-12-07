// core/scamwatch/status.ts — scan queue status for the root-only
// scan-queue command: row counts, budget usage, discovery flags and
// per-source stats.
import type { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';

import {
  DAY_MS,
  DISCOVERY_HOST_SEEN_MS,
  discoveryRowOf,
  listRows,
  MONTH_MS,
  num,
  oneOf,
  openScanQueue,
  readScanBudgets,
  rowOf,
  SCAN_ROW_FIELDS,
  scanCountSince,
  type ScanQueueState,
  type ScanQueueStatus,
  type ScanSourceStat,
  txt,
  usageSince,
} from './queue.ts';

// Status for the root-only scan-queue command. Newest rows are capped so the
// command stays readable; budget values come from the same reader the worker
// uses, so invalid budget config fails both paths alike.
export const scanQueueStatus = (ctx: ServerContext): ScanQueueStatus => {
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const db = openScanQueue(ctx);
  try {
    const counts: Record<ScanQueueState, number> = {
      done: 0,
      error: 0,
      queued: 0,
      scanning: 0,
    };
    for (const row of db
      .prepare('SELECT state, COUNT(*) AS count FROM scan_queue GROUP BY state')
      .all()) {
      const r = row as Record<string, unknown>;
      const state = oneOf(r.state, 'state', [
        'done',
        'error',
        'queued',
        'scanning',
      ]);
      counts[state] = num(r.count, 'count');
    }

    const month = usageSince(db, nowMs - MONTH_MS);

    const countRow = db
      .prepare(
        "SELECT COUNT(*) AS count FROM scan_queue WHERE state = 'done' " +
          "AND verdict IN ('candidate', 'review') AND reviewed_ms = 0",
      )
      .get() as Record<string, unknown>;

    const reviewCandidates = db
      .prepare(
        `SELECT ${SCAN_ROW_FIELDS} FROM scan_queue WHERE state = 'done' ` +
          "AND verdict IN ('candidate', 'review') AND reviewed_ms = 0 " +
          'ORDER BY scan_finished_ms DESC LIMIT 50',
      )
      .all()
      .map(rowOf);

    const flags = db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          "WHERE kind = 'flag' ORDER BY seen_ms DESC LIMIT 20",
      )
      .all()
      .map(discoveryRowOf);

    const runs = db
      .prepare(
        "SELECT key, seen_ms FROM scan_discovery WHERE kind = 'source' " +
          'ORDER BY key',
      )
      .all() as Record<string, unknown>[];

    return {
      budgets: readScanBudgets(ctx),
      candidates: num(countRow.count, 'count'),
      counts,
      dayScans: scanCountSince(db, nowMs - DAY_MS),
      discoveryRuns: runs.map((r) => ({
        lastMs: num(r.seen_ms, 'seen_ms'),
        source: txt(r.key, 'key'),
      })),
      flags,
      monthAcu: month.acu,
      monthCost: month.cost,
      monthScans: scanCountSince(db, nowMs - MONTH_MS),
      reviewCandidates,
      rows: listRows(db, 10),
      sources: sourceStats(db, nowMs),
      unknownUsage: month.unknown,
    };
  } finally {
    db.close();
  }
};

// Per-source discovery stats: hosts seen in the last 30 days, currently
// queued rows and done rows whose verdict is 'candidate'.
const sourceStats = (db: DatabaseSync, nowMs: number): ScanSourceStat[] => {
  const map = new Map<string, ScanSourceStat>();
  const stat = (source: string): ScanSourceStat => {
    let s = map.get(source);
    if (s === undefined) {
      s = { proposals: 0, queued: 0, seen: 0, source };
      map.set(source, s);
    }
    return s;
  };

  for (const r of db
    .prepare(
      'SELECT source, ' +
        "SUM(CASE WHEN state = 'queued' THEN 1 ELSE 0 END) AS queued, " +
        "SUM(CASE WHEN state = 'done' AND verdict = 'candidate' THEN 1 ELSE 0 END) AS proposals " +
        "FROM scan_queue WHERE source != '' GROUP BY source",
    )
    .all() as Record<string, unknown>[]) {
    const s = stat(txt(r.source, 'source'));
    s.queued = num(r.queued, 'queued');
    s.proposals = num(r.proposals, 'proposals');
  }

  for (const r of db
    .prepare(
      'SELECT source, COUNT(*) AS seen FROM scan_discovery ' +
        "WHERE kind = 'host' AND seen_ms >= ? GROUP BY source",
    )
    .all(nowMs - DISCOVERY_HOST_SEEN_MS) as Record<string, unknown>[]) {
    stat(txt(r.source, 'source')).seen = num(r.seen, 'seen');
  }

  return [...map.values()].sort((a, b) => a.source.localeCompare(b.source));
};
