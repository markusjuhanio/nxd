// core/scamwatch/submit.ts — scan queue submission: manual/CLI intake,
// background discovery hand-off, and scan-entry revalidation requests.
import type { ServerContext } from '../runtime/context.ts';

import { canonicalScanHost } from '../lists/host.ts';
import { listActiveScanEntryRows } from '../store/catalog.ts';
import { readStore } from '../store/db.ts';
import { scanBudgetHost, scanPrecheck } from './intake.ts';
import {
  DISCOVERY_HOST_SEEN_MS,
  ERROR_BACKOFF_MS,
  getRow,
  markDiscoveryRow,
  MAX_BACKGROUND_QUEUED,
  MAX_QUEUED_ROWS,
  num,
  openScanQueue,
  queuedCount,
  REVALIDATE_AHEAD_MS,
  type ScanLane,
  type ScanQueueRow,
  type ScanSubmitResult,
} from './queue.ts';

// Submit one canonical host: free precheck answers, exact-host cache
// reuse, active-row dedupe, and same-host error backoff run first. A
// full queue is reported without storing the host. `lane` picks the
// budget lane and `source` the discovery source tag ('user' submits
// pass '' for CLI/manual, 'web' for the public report form).
const submitCore = async (
  ctx: ServerContext,
  host: string,
  lane: ScanLane,
  source: string,
): Promise<ScanSubmitResult> => {
  const precheck = await scanPrecheck(ctx, host);
  if (precheck !== 'none') {
    return { host, kind: precheck };
  }

  const nowMs = ctx.deps.nowMs ?? Date.now();
  const budgetHost = scanBudgetHost(host);
  const db = openScanQueue(ctx);
  try {
    const existing = getRow(db, host);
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
      return { host, kind: 'active', row: getRow(db, host) as ScanQueueRow };
    }

    if (existing !== undefined && existing.state === 'error') {
      const finished = Math.max(existing.scanFinishedMs, existing.updatedMs);
      if (nowMs - finished < ERROR_BACKOFF_MS) {
        return { host, kind: 'backoff', row: existing };
      }
    }

    if (existing === undefined || existing.state !== 'queued') {
      if (queuedCount(db) >= MAX_QUEUED_ROWS) {
        return { host, kind: 'queue-full' };
      }
      if (
        lane === 'background' &&
        queuedCount(db, 'background') >= MAX_BACKGROUND_QUEUED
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
      row: getRow(db, host) as ScanQueueRow,
    };
  } finally {
    db.close();
  }
};

// Manual/CLI submission — always the user lane; `source` tags non-CLI
// origins (the public form passes 'web').
export const submitScan = async (
  ctx: ServerContext,
  input: string,
  source = '',
): Promise<ScanSubmitResult> => {
  const host = canonicalScanHost(input);
  return submitCore(ctx, host, 'user', source);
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
  ctx: ServerContext,
  input: string,
  source: string,
): Promise<ScanSubmitResult> => {
  const host = canonicalScanHost(input);
  const nowMs = ctx.deps.nowMs ?? Date.now();
  const db = openScanQueue(ctx);
  try {
    const seen = db
      .prepare(
        "SELECT seen_ms FROM scan_discovery WHERE kind = 'host' AND key = ?",
      )
      .get(host) as Record<string, unknown> | undefined;
    if (
      seen !== undefined &&
      num(seen.seen_ms, 'seen_ms') > nowMs - DISCOVERY_HOST_SEEN_MS
    ) {
      return { host, kind: 'seen' };
    }

    if (queuedCount(db, 'background') >= MAX_BACKGROUND_QUEUED) {
      return { host, kind: 'queue-full' };
    }
  } finally {
    db.close();
  }

  const result = await submitCore(ctx, host, 'background', source);
  if (BACKGROUND_SEEN_KINDS.has(result.kind)) {
    const mark = openScanQueue(ctx);
    try {
      markDiscoveryRow(mark, 'host', host, '', source, nowMs);
    } finally {
      mark.close();
    }
  }

  return result;
};

// Revalidation: a scan-published entry inside its last
// REVALIDATE_AHEAD_MS gets one background rescan per expiry. The row's
// revalidate_ms stores the expires_ms it serves, so a failed attempt is
// not retried until the entry extends. Manual entries keep their
// owner-set expiry and are never requeued. The bypass of
// submitCore's cache/seen/backoff rules is the point: the host is
// probably still blocked, and a fresh scan is what revalidation is.
export const requestScanRevalidation = (
  ctx: ServerContext,
  host: string,
  expiresMs: number,
): boolean => {
  const nowMs = ctx.deps.nowMs ?? Date.now();
  const db = openScanQueue(ctx);
  try {
    const existing = getRow(db, host);
    if (existing !== undefined) {
      if (
        existing.state === 'queued' ||
        existing.state === 'scanning' ||
        existing.revalidateMs === expiresMs
      ) {
        return false;
      }
    }

    // Same caps as submitCore: a full queue retries next minute via
    // queueScanRevalidations, so a false here is not an error.
    if (
      queuedCount(db) >= MAX_QUEUED_ROWS ||
      queuedCount(db, 'background') >= MAX_BACKGROUND_QUEUED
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
      ).run(scanBudgetHost(host), '', '', expiresMs, nowMs, nowMs, host);
      return true;
    }

    db.prepare(
      'INSERT INTO scan_queue (' +
        'host, budget_host, lane, state, outcome, verdict, report_count, ' +
        'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
        'cost, error, source, reviewed_ms, revalidate_ms, created_ms, updated_ms' +
        ") VALUES (?, ?, 'background', 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', '', 0, ?, ?, ?)",
    ).run(host, scanBudgetHost(host), expiresMs, nowMs, nowMs);

    return true;
  } finally {
    db.close();
  }
};

// The every-minute revalidation pass (scan-worker runs it between the
// entry sweep and the scan): scan-published entries inside their last
// REVALIDATE_AHEAD_MS get one background rescan per expiry.
export const queueScanRevalidations = (ctx: ServerContext): number => {
  const nowMs = ctx.deps.nowMs ?? Date.now();
  const due =
    readStore(ctx.dataDb, (db) =>
      listActiveScanEntryRows(db, nowMs).filter(
        (row) =>
          row.source === 'scan' && row.expiresMs <= nowMs + REVALIDATE_AHEAD_MS,
      ),
    ) ?? [];

  let queued = 0;
  for (const row of due) {
    if (requestScanRevalidation(ctx, row.host, row.expiresMs)) {
      queued++;
    }
  }

  return queued;
};
