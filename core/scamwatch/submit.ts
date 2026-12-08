// core/scamwatch/submit.ts — scan queue submission: manual/CLI intake,
// background discovery hand-off, and scan-entry revalidation requests.
import type { ServerContext } from '../runtime/context.ts';

import { canonicalizeScanHost } from '../lists/host.ts';
import { listActiveScanEntryRows } from '../store/catalog.ts';
import { readStore } from '../store/db.ts';
import { budgetHostOf, scanPrecheck } from './intake.ts';
import {
  countQueuedRows,
  DISCOVERY_HOST_SEEN_MS,
  ERROR_BACKOFF_MS,
  getScanQueueRow,
  MAX_BACKGROUND_QUEUED,
  MAX_QUEUED_ROWS,
  numberField,
  openScanQueue,
  REVALIDATE_AHEAD_MS,
  type ScanLane,
  type ScanQueueRow,
  type ScanSubmitResult,
  upsertDiscoveryRow,
} from './queue.ts';

// Submit one canonical host: free precheck answers, exact-host cache
// reuse, active-row dedupe, and same-host error backoff run first. A
// full queue is reported without storing the host. `lane` picks the
// budget lane and `source` the discovery source tag ('user' submits
// pass '').
const submitScanHost = async (
  context: ServerContext,
  host: string,
  lane: ScanLane,
  source: string,
): Promise<ScanSubmitResult> => {
  const precheck = await scanPrecheck(context, host);
  if (precheck !== 'none') {
    return { host, kind: precheck };
  }

  const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
  const budgetHost = budgetHostOf(host);
  const db = openScanQueue(context);
  try {
    const existing = getScanQueueRow(db, host);
    if (
      existing !== undefined &&
      existing.state === 'done' &&
      existing.cacheUntilMs > nowMs
    ) {
      return { host, kind: 'cached', row: existing };
    }

    if (
      existing !== undefined &&
      (existing.state === 'queued' || existing.state === 'scanning')
    ) {
      // a manual submit of a discovered host promotes a still-queued
      // background row to the user lane; a scanning row keeps its lane —
      // the run already consumed background budget
      if (
        lane === 'user' &&
        existing.state === 'queued' &&
        existing.lane === 'background'
      ) {
        db.prepare(
          "UPDATE scan_queue SET lane = 'user', report_count = report_count + 1, updated_ms = ? WHERE host = ?",
        ).run(nowMs, host);
      } else {
        db.prepare(
          'UPDATE scan_queue SET report_count = report_count + 1, updated_ms = ? WHERE host = ?',
        ).run(nowMs, host);
      }
      return {
        host,
        kind: 'active',
        row: getScanQueueRow(db, host) as ScanQueueRow,
      };
    }

    if (existing !== undefined && existing.state === 'error') {
      const finished = Math.max(existing.scanFinishedMs, existing.updatedMs);
      if (nowMs - finished < ERROR_BACKOFF_MS) {
        return { host, kind: 'backoff', row: existing };
      }
    }

    if (existing === undefined || existing.state !== 'queued') {
      if (countQueuedRows(db) >= MAX_QUEUED_ROWS) {
        return { host, kind: 'queue-full' };
      }
      if (
        lane === 'background' &&
        countQueuedRows(db, 'background') >= MAX_BACKGROUND_QUEUED
      ) {
        return { host, kind: 'queue-full' };
      }
    }

    if (existing === undefined) {
      db.prepare(
        'INSERT INTO scan_queue (' +
          'host, budget_host, lane, state, outcome, verdict, report_count, ' +
          'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
          'cost, error, source, created_ms, updated_ms' +
          ") VALUES (?, ?, ?, 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', ?, ?, ?)",
      ).run(host, budgetHost, lane, source, nowMs, nowMs);
    } else {
      db.prepare(
        'UPDATE scan_queue SET budget_host = ?, lane = ?, state = ?, outcome = ?, ' +
          'verdict = ?, report_count = report_count + 1, scan_started_ms = 0, ' +
          'scan_finished_ms = 0, cache_until_ms = 0, session_id = ?, acus = NULL, ' +
          'cost = NULL, error = ?, source = ?, reviewed_ms = 0, revalidate_ms = 0, ' +
          'created_ms = ?, updated_ms = ? WHERE host = ?',
      ).run(
        budgetHost,
        lane,
        'queued',
        '',
        '',
        '',
        '',
        source,
        nowMs,
        nowMs,
        host,
      );
    }

    return {
      host,
      inserted: true,
      kind: 'queued',
      row: getScanQueueRow(db, host) as ScanQueueRow,
    };
  } finally {
    db.close();
  }
};

// Manual/CLI submission — always the user lane with no discovery source.
export const submitScan = async (
  context: ServerContext,
  input: string,
): Promise<ScanSubmitResult> => {
  const host = canonicalizeScanHost(input);
  return submitScanHost(context, host, 'user', '');
};

// Background discovery submission. The seen check and the
// background lane cap run before the precheck dig so a full lane costs
// nothing per run; terminal outcomes mark the host seen for 30 days while
// queue-full/backoff stay unstored — cumulative feeds retry next run.
const BACKGROUND_SEEN_KINDS = new Set([
  'active',
  'blocked',
  'cached',
  'nonexistent',
  'official',
  'queued',
  'whitelisted',
]);

export const submitBackgroundScan = async (
  context: ServerContext,
  input: string,
  source: string,
): Promise<ScanSubmitResult> => {
  const host = canonicalizeScanHost(input);
  const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
  const db = openScanQueue(context);
  try {
    const seenRecord = db
      .prepare(
        "SELECT seen_ms FROM scan_discovery WHERE kind = 'host' AND key = ?",
      )
      .get(host) as Record<string, unknown> | undefined;
    if (
      seenRecord !== undefined &&
      numberField(seenRecord, 'seen_ms') > nowMs - DISCOVERY_HOST_SEEN_MS
    ) {
      return { host, kind: 'seen' };
    }

    if (countQueuedRows(db, 'background') >= MAX_BACKGROUND_QUEUED) {
      return { host, kind: 'queue-full' };
    }
  } finally {
    db.close();
  }

  const result = await submitScanHost(context, host, 'background', source);
  if (BACKGROUND_SEEN_KINDS.has(result.kind)) {
    const markDb = openScanQueue(context);
    try {
      upsertDiscoveryRow(markDb, 'host', host, '', source, nowMs);
    } finally {
      markDb.close();
    }
  }

  return result;
};

// Revalidation: a scan-published entry inside its last
// REVALIDATE_AHEAD_MS gets one background rescan per expiry. The row's
// revalidate_ms stores the expires_ms it serves, so a failed attempt is
// not retried until the entry extends. Manual entries keep their
// owner-set expiry and are never requeued. The bypass of
// submitScanHost's cache/seen/backoff rules is the point: the host is
// probably still blocked, and a fresh scan is what revalidation is.
export const requestScanRevalidation = (
  context: ServerContext,
  host: string,
  expiresMs: number,
): boolean => {
  const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
  const db = openScanQueue(context);
  try {
    const existing = getScanQueueRow(db, host);
    if (existing !== undefined) {
      if (
        existing.state === 'queued' ||
        existing.state === 'scanning' ||
        existing.revalidateMs === expiresMs
      ) {
        return false;
      }
    }

    // Same caps as submitScanHost: a full queue retries next minute via
    // queueScanRevalidations, so a false here is not an error.
    if (
      countQueuedRows(db) >= MAX_QUEUED_ROWS ||
      countQueuedRows(db, 'background') >= MAX_BACKGROUND_QUEUED
    ) {
      return false;
    }

    if (existing !== undefined) {
      // created_ms refreshes: the queued-row purge measures it, and
      // first-seen already lives in scan_entries.first_seen_ms
      db.prepare(
        "UPDATE scan_queue SET budget_host = ?, lane = 'background', state = 'queued', " +
          "outcome = '', verdict = '', scan_started_ms = 0, scan_finished_ms = 0, " +
          'cache_until_ms = 0, session_id = ?, acus = NULL, cost = NULL, error = ?, ' +
          'revalidate_ms = ?, reviewed_ms = 0, created_ms = ?, updated_ms = ? WHERE host = ?',
      ).run(budgetHostOf(host), '', '', expiresMs, nowMs, nowMs, host);
      return true;
    }

    db.prepare(
      'INSERT INTO scan_queue (' +
        'host, budget_host, lane, state, outcome, verdict, report_count, ' +
        'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
        'cost, error, source, reviewed_ms, revalidate_ms, created_ms, updated_ms' +
        ") VALUES (?, ?, 'background', 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', '', 0, ?, ?, ?)",
    ).run(host, budgetHostOf(host), expiresMs, nowMs, nowMs);

    return true;
  } finally {
    db.close();
  }
};

// The every-minute revalidation pass (scan-worker runs it between the
// entry sweep and the scan): scan-published entries inside their last
// REVALIDATE_AHEAD_MS get one background rescan per expiry.
export const queueScanRevalidations = (context: ServerContext): number => {
  const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
  const due =
    readStore(context.dataDb, (db) =>
      listActiveScanEntryRows(db, nowMs).filter(
        (row) =>
          row.source === 'scan' && row.expiresMs <= nowMs + REVALIDATE_AHEAD_MS,
      ),
    ) ?? [];

  let queued = 0;
  for (const row of due) {
    if (requestScanRevalidation(context, row.host, row.expiresMs)) {
      queued++;
    }
  }

  return queued;
};
