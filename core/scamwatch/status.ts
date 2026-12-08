// core/scamwatch/status.ts — scan queue status for the root-only
// scan-queue command: row counts, budget usage, discovery flags and
// per-source stats.
import type { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';

import {
  countScansSince,
  DAY_MS,
  DISCOVERY_HOST_SEEN_MS,
  enumField,
  listScanQueueRows,
  MONTH_MS,
  numberField,
  openScanQueue,
  parseScanDiscoveryRow,
  parseScanQueueRow,
  readScanBudgets,
  SCAN_QUEUE_COLUMNS,
  type ScanQueueState,
  type ScanQueueStatus,
  type ScanSourceStat,
  scanUsageSince,
  stringField,
} from './queue.ts';

// Status for the root-only scan-queue command. Newest rows are capped so the
// command stays readable; budget values come from the same reader the worker
// uses, so invalid budget config fails both paths alike.
export const scanQueueStatus = (context: ServerContext): ScanQueueStatus => {
  const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
  const db = openScanQueue(context);
  try {
    const counts: Record<ScanQueueState, number> = {
      done: 0,
      error: 0,
      queued: 0,
      scanning: 0,
    };
    for (const record of db
      .prepare('SELECT state, COUNT(*) AS count FROM scan_queue GROUP BY state')
      .all() as Record<string, unknown>[]) {
      const state = enumField(record, 'state', [
        'done',
        'error',
        'queued',
        'scanning',
      ]);
      counts[state] = numberField(record, 'count');
    }

    const monthUsage = scanUsageSince(db, nowMs - MONTH_MS);

    const candidateCountRow = db
      .prepare(
        "SELECT COUNT(*) AS count FROM scan_queue WHERE state = 'done' " +
          "AND verdict IN ('candidate', 'review') AND reviewed_ms = 0",
      )
      .get() as Record<string, unknown>;

    const reviewCandidates = db
      .prepare(
        `SELECT ${SCAN_QUEUE_COLUMNS} FROM scan_queue WHERE state = 'done' ` +
          "AND verdict IN ('candidate', 'review') AND reviewed_ms = 0 " +
          'ORDER BY scan_finished_ms DESC LIMIT 50',
      )
      .all()
      .map(parseScanQueueRow);

    const flags = db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          "WHERE kind = 'flag' ORDER BY seen_ms DESC LIMIT 20",
      )
      .all()
      .map(parseScanDiscoveryRow);

    const sourceRunRows = db
      .prepare(
        "SELECT key, seen_ms FROM scan_discovery WHERE kind = 'source' " +
          'ORDER BY key',
      )
      .all() as Record<string, unknown>[];

    return {
      budgets: readScanBudgets(context),
      candidates: numberField(candidateCountRow, 'count'),
      counts,
      dayScans: countScansSince(db, nowMs - DAY_MS),
      discoveryRuns: sourceRunRows.map((record) => ({
        lastMs: numberField(record, 'seen_ms'),
        source: stringField(record, 'key'),
      })),
      flags,
      monthAcu: monthUsage.acu,
      monthCost: monthUsage.cost,
      monthScans: countScansSince(db, nowMs - MONTH_MS),
      reviewCandidates,
      rows: listScanQueueRows(db, 10),
      sources: scanSourceStats(db, nowMs),
      unknownUsage: monthUsage.unknown,
    };
  } finally {
    db.close();
  }
};

// Per-source discovery stats: hosts seen in the last 30 days, currently
// queued rows and done rows whose verdict is 'candidate'.
const scanSourceStats = (db: DatabaseSync, nowMs: number): ScanSourceStat[] => {
  const statsBySource = new Map<string, ScanSourceStat>();
  const statFor = (source: string): ScanSourceStat => {
    let entry = statsBySource.get(source);
    if (entry === undefined) {
      entry = { proposals: 0, queued: 0, seen: 0, source };
      statsBySource.set(source, entry);
    }
    return entry;
  };

  for (const record of db
    .prepare(
      'SELECT source, ' +
        "SUM(CASE WHEN state = 'queued' THEN 1 ELSE 0 END) AS queued, " +
        "SUM(CASE WHEN state = 'done' AND verdict = 'candidate' THEN 1 ELSE 0 END) AS proposals " +
        "FROM scan_queue WHERE source != '' GROUP BY source",
    )
    .all() as Record<string, unknown>[]) {
    const entry = statFor(stringField(record, 'source'));
    entry.queued = numberField(record, 'queued');
    entry.proposals = numberField(record, 'proposals');
  }

  for (const record of db
    .prepare(
      'SELECT source, COUNT(*) AS seen FROM scan_discovery ' +
        "WHERE kind = 'host' AND seen_ms >= ? GROUP BY source",
    )
    .all(nowMs - DISCOVERY_HOST_SEEN_MS) as Record<string, unknown>[]) {
    statFor(stringField(record, 'source')).seen = numberField(record, 'seen');
  }

  return [...statsBySource.values()].sort((first, second) =>
    first.source.localeCompare(second.source),
  );
};
