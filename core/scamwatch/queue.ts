// core/scamwatch/queue.ts — private scan queue: canonical-host intake
// hand-off, exact-host cache, SQLite queue at queue.sqlite, one-worker
// scan selection, and local cost budgets. The queue stores canonical
// hosts only; submitted URL paths, query strings, fragments, and userinfo
// never reach the database or the scanner.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';
import type { ScanAttemptSuccess } from './scanner.ts';
import type { ScanEvaluation, ScanOutput } from './verdicts.ts';

import {
  scanEntryPublish,
  scanEntryRevalidationClose,
} from '../lists/entries.ts';
import { canonicalScanHost } from '../lists/host.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import { readIfExists, withFileLock } from '../runtime/fsx.ts';
import { listActiveScanEntryRows, readStore } from '../store/db.ts';
import { scanBudgetHost, scanPrecheck, type ScanPrecheck } from './intake.ts';
import { scanDomainAttempt } from './scanner.ts';

const DAY_MS = 24 * 3600 * 1000;
const ERROR_BACKOFF_MS = 15 * 60 * 1000;
const LOCK_BUSY = 'scan worker is busy';
const MAX_BACKGROUND_QUEUED = 50;
const MAX_QUEUED_ROWS = 100;
const MAX_SCAN_ACU = 3;
const MONTH_MS = 30 * DAY_MS;
const QUEUED_EXPIRY_MS = 7 * DAY_MS;
const REVALIDATE_AHEAD_MS = DAY_MS;
const STALE_SCANNING_MS = 20 * 60 * 1000;
// background discovery: a host stays "seen" for 30 days so
// cumulative feeds do not resubmit it; RSS items re-check after 7 days;
// discovery rows older than 90 days are pruned by runDiscovery.
const DISCOVERY_HOST_SEEN_MS = 30 * DAY_MS;
const DISCOVERY_PRUNE_MS = 90 * DAY_MS;

export type ScanLane = 'background' | 'user';
export type ScanQueueState = 'done' | 'error' | 'queued' | 'scanning';

export interface ScanQueueRow {
  acus: null | number;
  budgetHost: string;
  cacheUntilMs: number;
  cost: null | number;
  createdMs: number;
  error: string;
  host: string;
  lane: ScanLane;
  outcome: '' | ScanOutput['outcome'];
  reportCount: number;
  revalidateMs: number;
  reviewedMs: number;
  scanFinishedMs: number;
  scanStartedMs: number;
  sessionId: string;
  source: string;
  state: ScanQueueState;
  updatedMs: number;
  verdict: '' | ScanEvaluation['verdict'];
}

export interface ScanBudgets {
  maxAcuPerMonth: number;
  maxDomainScansPerDay: number;
  maxScansPerDay: number;
  maxScansPerMonth: number;
}

export type ScanSubmitResult =
  | {
      host: string;
      kind: 'blocked' | 'nonexistent' | 'official' | 'whitelisted';
    }
  | { host: string; kind: 'active' | 'backoff' | 'cached'; row: ScanQueueRow }
  | { host: string; kind: 'queue-full' | 'seen' }
  | { host: string; inserted: boolean; kind: 'queued'; row: ScanQueueRow };

export type ScanWorkerResult =
  | { kind: 'busy' | 'none' }
  | { host: string; kind: 'budget' }
  | { host: string; kind: 'precheck'; precheck: ScanPrecheck }
  | { host: string; kind: 'scan-error'; row: ScanQueueRow }
  | {
      host: string;
      kind: 'scanned';
      result: ScanAttemptSuccess;
      row: ScanQueueRow;
    };

export interface ScanDiscoveryFlag {
  detail: string;
  key: string;
  seenMs: number;
  source: string;
}

export interface ScanSourceStat {
  proposals: number;
  queued: number;
  seen: number;
  source: string;
}

// kind='source' discovery rows: the last successful run per source.
export interface ScanDiscoveryRun {
  lastMs: number;
  source: string;
}

export interface ScanQueueStatus {
  budgets: ScanBudgets;
  candidates: number;
  counts: Record<ScanQueueState, number>;
  dayScans: number;
  discoveryRuns: ScanDiscoveryRun[];
  flags: ScanDiscoveryFlag[];
  monthAcu: number;
  monthCost: number;
  monthScans: number;
  reviewCandidates: ScanQueueRow[];
  rows: ScanQueueRow[];
  sources: ScanSourceStat[];
  unknownUsage: number;
}

const SCAN_QUEUE_SCHEMA = `
CREATE TABLE IF NOT EXISTS scan_queue (
  host TEXT PRIMARY KEY,
  budget_host TEXT NOT NULL,
  lane TEXT NOT NULL,
  state TEXT NOT NULL,
  outcome TEXT NOT NULL,
  verdict TEXT NOT NULL,
  report_count INTEGER NOT NULL,
  scan_started_ms INTEGER NOT NULL,
  scan_finished_ms INTEGER NOT NULL,
  cache_until_ms INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  acus REAL,
  cost REAL,
  error TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  reviewed_ms INTEGER NOT NULL DEFAULT 0,
  revalidate_ms INTEGER NOT NULL DEFAULT 0,
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scan_queue_state_lane_created
  ON scan_queue (state, lane, created_ms);
CREATE INDEX IF NOT EXISTS scan_queue_started
  ON scan_queue (scan_started_ms);
CREATE INDEX IF NOT EXISTS scan_queue_budget_started
  ON scan_queue (budget_host, scan_started_ms);
-- roadmap 6b — discovery bookkeeping: kind 'host'/'item'/'source' rows
-- are the seen-suppression store, kind 'flag' rows carry unknown-brand
-- Traficom articles (detail = title, key = article link) for the owner.
CREATE TABLE IF NOT EXISTS scan_discovery (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  seen_ms INTEGER NOT NULL,
  PRIMARY KEY (kind, key)
);
CREATE TABLE IF NOT EXISTS scan_attempts (
  id INTEGER PRIMARY KEY,
  host TEXT NOT NULL,
  budget_host TEXT NOT NULL,
  lane TEXT NOT NULL,
  started_ms INTEGER NOT NULL,
  acus REAL,
  cost REAL
);
CREATE INDEX IF NOT EXISTS scan_attempts_started
  ON scan_attempts (started_ms);
CREATE INDEX IF NOT EXISTS scan_attempts_budget_started
  ON scan_attempts (budget_host, started_ms);
`;

const SCAN_ROW_FIELDS =
  'host, budget_host, lane, state, outcome, verdict, report_count, ' +
  'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
  'cost, error, source, reviewed_ms, revalidate_ms, created_ms, updated_ms';

const scanErr = (message: string): never => {
  throw new NxdError('failed', `scan queue invalid: ${message}`);
};

const txt = (value: unknown, field: string): string => {
  if (typeof value !== 'string') {
    scanErr(field);
  }
  return value as string;
};

const num = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    scanErr(field);
  }
  return value as number;
};

const numOrNull = (value: unknown, field: string): null | number => {
  if (value === null) {
    return null;
  }
  return num(value, field);
};

const oneOf = <T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
): T => {
  const text = txt(value, field);
  if (!allowed.includes(text as T)) {
    scanErr(field);
  }
  return text as T;
};

const emptyOrOneOf = <T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
): '' | T => {
  const text = txt(value, field);
  if (text !== '' && !allowed.includes(text as T)) {
    scanErr(field);
  }
  return text as '' | T;
};

const rowOf = (value: unknown): ScanQueueRow => {
  const r = value as Record<string, unknown>;
  return {
    acus: numOrNull(r.acus, 'acus'),
    budgetHost: txt(r.budget_host, 'budget_host'),
    cacheUntilMs: num(r.cache_until_ms, 'cache_until_ms'),
    cost: numOrNull(r.cost, 'cost'),
    createdMs: num(r.created_ms, 'created_ms'),
    error: txt(r.error, 'error'),
    host: txt(r.host, 'host'),
    lane: oneOf(r.lane, 'lane', ['background', 'user']),
    outcome: emptyOrOneOf(r.outcome, 'outcome', [
      'error',
      'legitimate',
      'scam',
      'unclear',
    ]),
    reportCount: num(r.report_count, 'report_count'),
    revalidateMs: num(r.revalidate_ms, 'revalidate_ms'),
    reviewedMs: num(r.reviewed_ms, 'reviewed_ms'),
    scanFinishedMs: num(r.scan_finished_ms, 'scan_finished_ms'),
    scanStartedMs: num(r.scan_started_ms, 'scan_started_ms'),
    sessionId: txt(r.session_id, 'session_id'),
    source: txt(r.source, 'source'),
    state: oneOf(r.state, 'state', ['done', 'error', 'queued', 'scanning']),
    updatedMs: num(r.updated_ms, 'updated_ms'),
    verdict: emptyOrOneOf(r.verdict, 'verdict', [
      'candidate',
      'rejected',
      'review',
    ]),
  };
};

export const scanQueueDbPath = (ctx: ServerContext): string =>
  join(ctx.scanDir, 'queue.sqlite');

const openScanQueue = (ctx: ServerContext): DatabaseSync => {
  mkdirSync(ctx.scanDir, { recursive: true });
  chmodSync(ctx.scanDir, 0o700);
  const path = scanQueueDbPath(ctx);
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode=WAL');
  db.exec(SCAN_QUEUE_SCHEMA);
  // CREATE TABLE IF NOT EXISTS does not touch existing tables, so
  // later columns are added one by one
  const columns = new Set(
    (
      db.prepare('PRAGMA table_info(scan_queue)').all() as {
        name: string;
      }[]
    ).map((c) => c.name),
  );
  if (!columns.has('source')) {
    db.exec(
      "ALTER TABLE scan_queue ADD COLUMN source TEXT NOT NULL DEFAULT ''",
    );
  }
  if (!columns.has('reviewed_ms')) {
    db.exec(
      'ALTER TABLE scan_queue ADD COLUMN reviewed_ms INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!columns.has('revalidate_ms')) {
    db.exec(
      'ALTER TABLE scan_queue ADD COLUMN revalidate_ms INTEGER NOT NULL DEFAULT 0',
    );
  }
  for (const suffix of ['', '-shm', '-wal']) {
    const file = `${path}${suffix}`;
    if (existsSync(file)) {
      chmodSync(file, 0o600);
    }
  }
  return db;
};

const getRow = (db: DatabaseSync, host: string): ScanQueueRow | undefined => {
  const row = db
    .prepare(`SELECT ${SCAN_ROW_FIELDS} FROM scan_queue WHERE host = ?`)
    .get(host);
  return row === undefined ? undefined : rowOf(row);
};

const listRows = (db: DatabaseSync, limit: number): ScanQueueRow[] => {
  return db
    .prepare(
      `SELECT ${SCAN_ROW_FIELDS} FROM scan_queue ORDER BY updated_ms DESC, host ASC LIMIT ?`,
    )
    .all(limit)
    .map(rowOf);
};

const budgetValue = (
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  path: string,
): number => {
  const raw = env[key];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) {
    throw new NxdError('invalid', `invalid scan budget ${key} in ${path}`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new NxdError('invalid', `invalid scan budget ${key} in ${path}`);
  }
  return value;
};

export const readScanBudgets = (ctx: ServerContext): ScanBudgets => {
  const env = parseEnvFile(readIfExists(ctx.devinApiEnv) ?? '');
  return {
    maxAcuPerMonth: budgetValue(
      env,
      'SCAN_MAX_ACU_PER_MONTH',
      30,
      ctx.devinApiEnv,
    ),
    maxDomainScansPerDay: budgetValue(
      env,
      'SCAN_MAX_DOMAIN_SCANS_PER_DAY',
      1,
      ctx.devinApiEnv,
    ),
    maxScansPerDay: budgetValue(
      env,
      'SCAN_MAX_SCANS_PER_DAY',
      4,
      ctx.devinApiEnv,
    ),
    maxScansPerMonth: budgetValue(
      env,
      'SCAN_MAX_SCANS_PER_MONTH',
      120,
      ctx.devinApiEnv,
    ),
  };
};

const scanCountSince = (
  db: DatabaseSync,
  sinceMs: number,
  lane?: ScanLane,
): number => {
  const sql =
    'SELECT COUNT(*) AS count FROM scan_attempts WHERE started_ms >= ?' +
    (lane === undefined ? '' : ' AND lane = ?');
  const row = (
    lane === undefined
      ? db.prepare(sql).get(sinceMs)
      : db.prepare(sql).get(sinceMs, lane)
  ) as Record<string, unknown>;
  return num(row.count, 'count');
};

const domainScanCountSince = (
  db: DatabaseSync,
  budgetHost: string,
  sinceMs: number,
): number => {
  const row = db
    .prepare(
      'SELECT COUNT(*) AS count FROM scan_attempts ' +
        'WHERE started_ms >= ? AND budget_host = ?',
    )
    .get(sinceMs, budgetHost) as Record<string, unknown>;
  return num(row.count, 'count');
};

const usageSince = (
  db: DatabaseSync,
  sinceMs: number,
): { acu: number; cost: number; unknown: number } => {
  const row = db
    .prepare(
      'SELECT COALESCE(SUM(acus), 0) AS acu, ' +
        'COALESCE(SUM(cost), 0) AS cost, ' +
        'COALESCE(SUM(CASE WHEN acus IS NULL OR cost IS NULL THEN 1 ELSE 0 END), 0) AS unknown ' +
        'FROM scan_attempts WHERE started_ms >= ?',
    )
    .get(sinceMs) as Record<string, unknown>;
  return {
    acu: num(row.acu, 'acu'),
    cost: num(row.cost, 'cost'),
    unknown: num(row.unknown, 'unknown'),
  };
};

const recordScanStart = (
  db: DatabaseSync,
  row: ScanQueueRow,
  startedMs: number,
): number => {
  const result = db
    .prepare(
      'INSERT INTO scan_attempts (host, budget_host, lane, started_ms, acus, cost) ' +
        'VALUES (?, ?, ?, ?, NULL, NULL)',
    )
    .run(row.host, row.budgetHost, row.lane, startedMs);
  return Number(result.lastInsertRowid);
};

const recordScanUsage = (
  db: DatabaseSync,
  attemptId: number,
  acus: null | number,
  cost: null | number,
): void => {
  db.prepare('UPDATE scan_attempts SET acus = ?, cost = ? WHERE id = ?').run(
    acus,
    cost,
    attemptId,
  );
};

const budgetAllows = (
  db: DatabaseSync,
  row: ScanQueueRow,
  budgets: ScanBudgets,
  nowMs: number,
): boolean => {
  const dayStart = nowMs - DAY_MS;
  const monthStart = nowMs - MONTH_MS;
  if (scanCountSince(db, dayStart) >= budgets.maxScansPerDay) {
    return false;
  }
  if (scanCountSince(db, monthStart) >= budgets.maxScansPerMonth) {
    return false;
  }
  if (
    row.lane === 'background' &&
    scanCountSince(db, dayStart, 'background') >=
      Math.floor(budgets.maxScansPerDay / 2)
  ) {
    return false;
  }
  if (
    domainScanCountSince(db, row.budgetHost, dayStart) >=
    budgets.maxDomainScansPerDay
  ) {
    return false;
  }
  return (
    usageSince(db, monthStart).acu + MAX_SCAN_ACU <= budgets.maxAcuPerMonth
  );
};

const queuedCount = (db: DatabaseSync, lane?: ScanLane): number => {
  const row = (
    lane === undefined
      ? db
          .prepare(
            "SELECT COUNT(*) AS count FROM scan_queue WHERE state = 'queued'",
          )
          .get()
      : db
          .prepare(
            "SELECT COUNT(*) AS count FROM scan_queue WHERE state = 'queued' AND lane = ?",
          )
          .get(lane)
  ) as Record<string, unknown>;
  return num(row.count, 'count');
};

// --- background discovery bookkeeping ---
// scan_discovery rows: kind 'host' = seen-suppressed candidate host,
// kind 'item' = seen RSS article, kind 'source' = per-source last run,
// kind 'flag' = unknown-brand Traficom article for the owner.

export interface DiscoveryRow {
  detail: string;
  key: string;
  seenMs: number;
  source: string;
}

const discoveryRowOf = (value: unknown): DiscoveryRow => {
  const r = value as Record<string, unknown>;
  return {
    detail: txt(r.detail, 'detail'),
    key: txt(r.key, 'key'),
    seenMs: num(r.seen_ms, 'seen_ms'),
    source: txt(r.source, 'source'),
  };
};

const markDiscoveryRow = (
  db: DatabaseSync,
  kind: string,
  key: string,
  detail: string,
  source: string,
  seenMs: number,
): void => {
  db.prepare(
    'INSERT INTO scan_discovery (kind, key, detail, source, seen_ms) ' +
      'VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(kind, key) DO UPDATE SET detail = excluded.detail, ' +
      'source = excluded.source, seen_ms = excluded.seen_ms',
  ).run(kind, key, detail, source, seenMs);
};

export const discoveryGet = (
  ctx: ServerContext,
  kind: string,
  key: string,
): DiscoveryRow | undefined => {
  const db = openScanQueue(ctx);
  try {
    const row = db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          'WHERE kind = ? AND key = ?',
      )
      .get(kind, key);
    return row === undefined ? undefined : discoveryRowOf(row);
  } finally {
    db.close();
  }
};

export const discoveryMark = (
  ctx: ServerContext,
  kind: string,
  key: string,
  detail: string,
  source: string,
): void => {
  const db = openScanQueue(ctx);
  try {
    markDiscoveryRow(
      db,
      kind,
      key,
      detail,
      source,
      ctx.deps.nowMs ?? Date.now(),
    );
  } finally {
    db.close();
  }
};

export const discoveryList = (
  ctx: ServerContext,
  kind: string,
): DiscoveryRow[] => {
  const db = openScanQueue(ctx);
  try {
    return db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          'WHERE kind = ? ORDER BY seen_ms DESC',
      )
      .all(kind)
      .map(discoveryRowOf);
  } finally {
    db.close();
  }
};

export const discoveryPrune = (ctx: ServerContext): void => {
  const db = openScanQueue(ctx);
  try {
    db.prepare('DELETE FROM scan_discovery WHERE seen_ms < ?').run(
      (ctx.deps.nowMs ?? Date.now()) - DISCOVERY_PRUNE_MS,
    );
  } finally {
    db.close();
  }
};

// Owner review action behind `scan-queue review <host>`: stamps
// reviewed_ms on a done candidate/review row so the check warning
// clears. Returns false when no unreviewed row matched.
export const markScanReviewed = (ctx: ServerContext, host: string): boolean => {
  const db = openScanQueue(ctx);
  try {
    const nowMs = ctx.deps.nowMs ?? Date.now();
    const result = db
      .prepare(
        'UPDATE scan_queue SET reviewed_ms = ?, updated_ms = ? WHERE host = ? ' +
          "AND state = 'done' AND verdict IN ('candidate', 'review') " +
          'AND reviewed_ms = 0',
      )
      .run(nowMs, nowMs, host);
    return Number(result.changes) > 0;
  } finally {
    db.close();
  }
};

// Submit one canonical host after free answers, exact-host cache reuse,
// active-row dedupe, and same-host error backoff. A full queue is reported
// without storing the host. `lane` picks the budget lane and `source` the
// discovery source tag ('user' submits pass '').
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

// Manual/CLI submission — always the user lane with no discovery source.
export const submitScan = async (
  ctx: ServerContext,
  input: string,
): Promise<ScanSubmitResult> => {
  const host = canonicalScanHost(input);
  return submitCore(ctx, host, 'user', '');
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

const shortError = (ctx: ServerContext, err: unknown): string => {
  let text = Array.from(errText(err).split('\n', 1)[0], (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 || code === 127 ? ' ' : ch;
  })
    .join('')
    .trim()
    .slice(0, 160);
  const env = parseEnvFile(readIfExists(ctx.devinApiEnv) ?? '');
  for (const secret of [env.DEVIN_API_KEY, env.DEVIN_ORG_ID]) {
    if (secret !== undefined && secret !== '') {
      text = text.split(secret).join('[redacted]');
    }
  }
  return text === '' ? 'scan failed' : text;
};

const markError = (
  db: DatabaseSync,
  host: string,
  nowMs: number,
  error: string,
  usage?: {
    acus: null | number;
    cost: null | number;
    sessionId: string;
  },
): ScanQueueRow => {
  db.prepare(
    "UPDATE scan_queue SET state = 'error', scan_finished_ms = ?, " +
      'cache_until_ms = 0, session_id = ?, acus = ?, cost = ?, error = ?, updated_ms = ? ' +
      'WHERE host = ?',
  ).run(
    nowMs,
    usage?.sessionId ?? '',
    usage?.acus ?? null,
    usage?.cost ?? null,
    error,
    nowMs,
    host,
  );
  return getRow(db, host) as ScanQueueRow;
};

const markDone = (
  db: DatabaseSync,
  host: string,
  nowMs: number,
  result: ScanAttemptSuccess,
): ScanQueueRow => {
  const cacheHours =
    result.output.outcome === 'legitimate'
      ? 72
      : result.output.outcome === 'scam' || result.output.outcome === 'unclear'
        ? 6
        : 0;
  db.prepare(
    "UPDATE scan_queue SET state = 'done', outcome = ?, verdict = ?, " +
      'scan_finished_ms = ?, cache_until_ms = ?, session_id = ?, acus = ?, cost = ?, ' +
      "error = '', updated_ms = ? WHERE host = ?",
  ).run(
    result.output.outcome,
    result.evaluation.verdict,
    nowMs,
    cacheHours === 0 ? 0 : nowMs + cacheHours * 3600 * 1000,
    result.sessionId,
    result.acusConsumed,
    result.onDemandUsage,
    nowMs,
    host,
  );
  return getRow(db, host) as ScanQueueRow;
};

// Process at most one queued row under the scanDir pid lock. The lock is
// non-blocking: an overlapping cron or inline caller gets 'busy' instead of
// piling up behind the active worker.
export const processScanQueue = async (
  ctx: ServerContext,
): Promise<ScanWorkerResult> => {
  mkdirSync(ctx.scanDir, { recursive: true });
  chmodSync(ctx.scanDir, 0o700);
  try {
    return await withFileLock(
      ctx,
      join(ctx.scanDir, '.worker.lock'),
      { busy: LOCK_BUSY, waitMs: 0 },
      async () => {
        const db = openScanQueue(ctx);
        try {
          const nowMs = ctx.deps.nowMs ?? Date.now();
          db.prepare(
            "UPDATE scan_queue SET state = 'error', scan_finished_ms = ?, " +
              "cache_until_ms = 0, error = 'scan worker timed out', updated_ms = ? " +
              "WHERE state = 'scanning' AND scan_started_ms > 0 AND scan_started_ms < ?",
          ).run(nowMs, nowMs, nowMs - STALE_SCANNING_MS);
          db.prepare(
            "DELETE FROM scan_queue WHERE state = 'queued' AND created_ms < ?",
          ).run(nowMs - QUEUED_EXPIRY_MS);
          const rows = db
            .prepare(
              `SELECT ${SCAN_ROW_FIELDS} FROM scan_queue WHERE state = 'queued' ` +
                "ORDER BY CASE lane WHEN 'user' THEN 0 ELSE 1 END, created_ms ASC",
            )
            .all()
            .map(rowOf);
          if (rows.length === 0) {
            return { kind: 'none' };
          }
          const budgets = readScanBudgets(ctx);
          let budgetRow: ScanQueueRow | undefined;
          let precheckHit: { host: string; precheck: ScanPrecheck } | undefined;
          for (const row of rows) {
            let precheck = await scanPrecheck(ctx, row.host);
            if (row.revalidateMs > 0) {
              if (precheck === 'blocked') {
                // the block is the scan entry being revalidated — scan anyway
                precheck = 'none';
              } else if (precheck !== 'none') {
                // official/whitelisted/nonexistent → the entry has no
                // reason to block
                db.prepare('DELETE FROM scan_queue WHERE host = ?').run(
                  row.host,
                );
                try {
                  await scanEntryRevalidationClose(ctx, row.host);
                } catch {
                  // close failure → the entry expires on schedule
                }
                precheckHit ??= { host: row.host, precheck };
                continue;
              }
            }
            if (precheck !== 'none') {
              db.prepare('DELETE FROM scan_queue WHERE host = ?').run(row.host);
              precheckHit ??= { host: row.host, precheck };
              continue;
            }
            if (!budgetAllows(db, row, budgets, nowMs)) {
              budgetRow ??= row;
              continue;
            }
            const attemptId = recordScanStart(db, row, nowMs);
            db.prepare(
              "UPDATE scan_queue SET state = 'scanning', scan_started_ms = ?, " +
                'scan_finished_ms = 0, cache_until_ms = 0, session_id = ?, acus = NULL, ' +
                "cost = NULL, error = '', outcome = '', verdict = '', updated_ms = ? WHERE host = ?",
            ).run(nowMs, '', nowMs, row.host);
            try {
              const attempt = await scanDomainAttempt(ctx, row.host);
              const finishMs = ctx.deps.nowMs ?? Date.now();
              recordScanUsage(
                db,
                attemptId,
                attempt.acusConsumed,
                attempt.onDemandUsage,
              );
              if (attempt.ok) {
                if (attempt.output.outcome === 'error') {
                  markError(db, row.host, finishMs, 'scan outcome error', {
                    acus: attempt.acusConsumed,
                    cost: attempt.onDemandUsage,
                    sessionId: attempt.sessionId,
                  });
                  db.prepare(
                    'UPDATE scan_queue SET outcome = ?, verdict = ? WHERE host = ?',
                  ).run(
                    attempt.output.outcome,
                    attempt.evaluation.verdict,
                    row.host,
                  );
                  return {
                    host: row.host,
                    kind: 'scan-error',
                    row: getRow(db, row.host) as ScanQueueRow,
                  };
                }
                const done = markDone(db, row.host, finishMs, attempt);
                // a candidate verdict publishes itself; a
                // revalidation reject closes the entry early. Either
                // failure leaves the queue row done — the scan-review
                // warn covers a missed publish, an unclosed entry just
                // expires on schedule.
                if (attempt.evaluation.verdict === 'candidate') {
                  try {
                    await scanEntryPublish(ctx, {
                      brandKey: attempt.evaluation.brandKey ?? '',
                      firstSeenMs: row.createdMs,
                      host: row.host,
                      sessionId: attempt.sessionId,
                    });
                  } catch {
                    // publish failure → the row stays an unreviewed candidate
                  }
                } else if (
                  done.revalidateMs > 0 &&
                  attempt.evaluation.verdict === 'rejected'
                ) {
                  try {
                    await scanEntryRevalidationClose(ctx, row.host);
                  } catch {
                    // close failure → the entry expires on schedule
                  }
                }
                return {
                  host: row.host,
                  kind: 'scanned',
                  result: attempt,
                  row: done,
                };
              }
              const failed = markError(db, row.host, finishMs, attempt.error, {
                acus: attempt.acusConsumed,
                cost: attempt.onDemandUsage,
                sessionId: attempt.sessionId,
              });
              return { host: row.host, kind: 'scan-error', row: failed };
            } catch (err) {
              const finishMs = ctx.deps.nowMs ?? Date.now();
              const failed = markError(
                db,
                row.host,
                finishMs,
                shortError(ctx, err),
              );
              return { host: row.host, kind: 'scan-error', row: failed };
            }
          }
          if (budgetRow !== undefined) {
            return { host: budgetRow.host, kind: 'budget' };
          }
          if (precheckHit !== undefined) {
            return {
              host: precheckHit.host,
              kind: 'precheck',
              precheck: precheckHit.precheck,
            };
          }
          return { kind: 'none' };
        } finally {
          db.close();
        }
      },
    );
  } catch (err) {
    if (err instanceof NxdError && err.message === LOCK_BUSY) {
      return { kind: 'busy' };
    }
    throw err;
  }
};

// Status for the root-only scan-queue command. Newest rows are capped so the
// command stays readable; budget values come from the same reader the worker
// uses, so invalid budget config fails both paths alike.
export const scanQueueStatus = (ctx: ServerContext): ScanQueueStatus => {
  const nowMs = ctx.deps.nowMs ?? Date.now();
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
