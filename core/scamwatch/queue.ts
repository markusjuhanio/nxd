// core/scamwatch/queue.ts — private scan queue store: SQLite queue at
// queue.sqlite, row codecs, local cost budgets, and the discovery
// bookkeeping table. The queue stores canonical hosts only; submitted
// URL paths, query strings, fragments, and userinfo never reach the
// database or the scanner. submit.ts owns intake and revalidation,
// worker.ts the one-worker scan selection, status.ts the report view.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';
import type { ScanPrecheck } from './intake.ts';
import type { ScanAttemptSuccess } from './scanner.ts';
import type { ScanEvaluation, ScanOutput } from './verdicts.ts';

import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';

export const DAY_MS = 24 * 3600 * 1000;
export const ERROR_BACKOFF_MS = 15 * 60 * 1000;
export const WORKER_BUSY_MESSAGE = 'scan worker is busy';
export const MAX_BACKGROUND_QUEUED = 50;
export const MAX_QUEUED_ROWS = 100;
const MAX_SCAN_ACU = 3;
export const MONTH_MS = 30 * DAY_MS;
export const QUEUED_EXPIRY_MS = 7 * DAY_MS;
export const REVALIDATE_AHEAD_MS = DAY_MS;
export const STALE_SCANNING_MS = 20 * 60 * 1000;
// background discovery: a host stays "seen" for 30 days so
// cumulative feeds do not resubmit it; RSS items re-check after 7 days;
// discovery rows older than 90 days are pruned by runDiscovery.
export const DISCOVERY_HOST_SEEN_MS = 30 * DAY_MS;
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
-- discovery bookkeeping: kind 'host'/'item'/'source' rows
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

export const SCAN_QUEUE_COLUMNS =
  'host, budget_host, lane, state, outcome, verdict, report_count, ' +
  'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
  'cost, error, source, reviewed_ms, revalidate_ms, created_ms, updated_ms';

const invalidQueue = (message: string): never => {
  throw new NxdError('failed', `scan queue invalid: ${message}`);
};

export const stringField = (
  record: Record<string, unknown>,
  field: string,
): string => {
  const value = record[field];
  if (typeof value !== 'string') {
    invalidQueue(field);
  }
  return value as string;
};

export const numberField = (
  record: Record<string, unknown>,
  field: string,
): number => {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalidQueue(field);
  }
  return value as number;
};

const nullableNumberField = (
  record: Record<string, unknown>,
  field: string,
): null | number => {
  const value = record[field];
  if (value === null) {
    return null;
  }
  return numberField(record, field);
};

export const enumField = <T extends string>(
  record: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T => {
  const value = record[field];
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalidQueue(field);
  }
  return value as T;
};

const optionalEnumField = <T extends string>(
  record: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): '' | T => {
  const value = record[field];
  if (
    typeof value !== 'string' ||
    (value !== '' && !allowed.includes(value as T))
  ) {
    invalidQueue(field);
  }
  return value as '' | T;
};

export const parseScanQueueRow = (value: unknown): ScanQueueRow => {
  const record = value as Record<string, unknown>;
  return {
    acus: nullableNumberField(record, 'acus'),
    budgetHost: stringField(record, 'budget_host'),
    cacheUntilMs: numberField(record, 'cache_until_ms'),
    cost: nullableNumberField(record, 'cost'),
    createdMs: numberField(record, 'created_ms'),
    error: stringField(record, 'error'),
    host: stringField(record, 'host'),
    lane: enumField(record, 'lane', ['background', 'user']),
    outcome: optionalEnumField(record, 'outcome', [
      'error',
      'legitimate',
      'scam',
      'unclear',
    ]),
    reportCount: numberField(record, 'report_count'),
    revalidateMs: numberField(record, 'revalidate_ms'),
    reviewedMs: numberField(record, 'reviewed_ms'),
    scanFinishedMs: numberField(record, 'scan_finished_ms'),
    scanStartedMs: numberField(record, 'scan_started_ms'),
    sessionId: stringField(record, 'session_id'),
    source: stringField(record, 'source'),
    state: enumField(record, 'state', ['done', 'error', 'queued', 'scanning']),
    updatedMs: numberField(record, 'updated_ms'),
    verdict: optionalEnumField(record, 'verdict', [
      'candidate',
      'rejected',
      'review',
    ]),
  };
};

export const scanQueueDbPath = (context: ServerContext): string =>
  join(context.scanDir, 'queue.sqlite');

export const openScanQueue = (context: ServerContext): DatabaseSync => {
  mkdirSync(context.scanDir, { recursive: true });
  chmodSync(context.scanDir, 0o700);

  const path = scanQueueDbPath(context);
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
    ).map((column) => column.name),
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

export const getScanQueueRow = (
  db: DatabaseSync,
  host: string,
): ScanQueueRow | undefined => {
  const record = db
    .prepare(`SELECT ${SCAN_QUEUE_COLUMNS} FROM scan_queue WHERE host = ?`)
    .get(host);
  return record === undefined ? undefined : parseScanQueueRow(record);
};

export const listScanQueueRows = (
  db: DatabaseSync,
  limit: number,
): ScanQueueRow[] => {
  return db
    .prepare(
      `SELECT ${SCAN_QUEUE_COLUMNS} FROM scan_queue ORDER BY updated_ms DESC, host ASC LIMIT ?`,
    )
    .all(limit)
    .map(parseScanQueueRow);
};

const readBudgetValue = (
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

export const readScanBudgets = (context: ServerContext): ScanBudgets => {
  const env = parseEnvironmentFile(readIfExists(context.devinApiEnv) ?? '');
  return {
    maxAcuPerMonth: readBudgetValue(
      env,
      'SCAN_MAX_ACU_PER_MONTH',
      30,
      context.devinApiEnv,
    ),
    maxDomainScansPerDay: readBudgetValue(
      env,
      'SCAN_MAX_DOMAIN_SCANS_PER_DAY',
      1,
      context.devinApiEnv,
    ),
    maxScansPerDay: readBudgetValue(
      env,
      'SCAN_MAX_SCANS_PER_DAY',
      4,
      context.devinApiEnv,
    ),
    maxScansPerMonth: readBudgetValue(
      env,
      'SCAN_MAX_SCANS_PER_MONTH',
      120,
      context.devinApiEnv,
    ),
  };
};

export const countScansSince = (
  db: DatabaseSync,
  sinceMs: number,
  lane?: ScanLane,
): number => {
  const sql =
    'SELECT COUNT(*) AS count FROM scan_attempts WHERE started_ms >= ?' +
    (lane === undefined ? '' : ' AND lane = ?');
  const record = (
    lane === undefined
      ? db.prepare(sql).get(sinceMs)
      : db.prepare(sql).get(sinceMs, lane)
  ) as Record<string, unknown>;
  return numberField(record, 'count');
};

const countDomainScansSince = (
  db: DatabaseSync,
  budgetHost: string,
  sinceMs: number,
): number => {
  const record = db
    .prepare(
      'SELECT COUNT(*) AS count FROM scan_attempts ' +
        'WHERE started_ms >= ? AND budget_host = ?',
    )
    .get(sinceMs, budgetHost) as Record<string, unknown>;
  return numberField(record, 'count');
};

export const scanUsageSince = (
  db: DatabaseSync,
  sinceMs: number,
): { acu: number; cost: number; unknown: number } => {
  const record = db
    .prepare(
      'SELECT COALESCE(SUM(acus), 0) AS acu, ' +
        'COALESCE(SUM(cost), 0) AS cost, ' +
        'COALESCE(SUM(CASE WHEN acus IS NULL OR cost IS NULL THEN 1 ELSE 0 END), 0) AS unknown ' +
        'FROM scan_attempts WHERE started_ms >= ?',
    )
    .get(sinceMs) as Record<string, unknown>;
  return {
    acu: numberField(record, 'acu'),
    cost: numberField(record, 'cost'),
    unknown: numberField(record, 'unknown'),
  };
};

export const recordScanStart = (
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

export const recordScanUsage = (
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

export const budgetAllowsScan = (
  db: DatabaseSync,
  row: ScanQueueRow,
  budgets: ScanBudgets,
  nowMs: number,
): boolean => {
  const dayStart = nowMs - DAY_MS;
  const monthStart = nowMs - MONTH_MS;

  if (countScansSince(db, dayStart) >= budgets.maxScansPerDay) {
    return false;
  }
  if (countScansSince(db, monthStart) >= budgets.maxScansPerMonth) {
    return false;
  }
  if (
    row.lane === 'background' &&
    countScansSince(db, dayStart, 'background') >=
      Math.floor(budgets.maxScansPerDay / 2)
  ) {
    return false;
  }
  if (
    countDomainScansSince(db, row.budgetHost, dayStart) >=
    budgets.maxDomainScansPerDay
  ) {
    return false;
  }
  return (
    scanUsageSince(db, monthStart).acu + MAX_SCAN_ACU <= budgets.maxAcuPerMonth
  );
};

export const countQueuedRows = (db: DatabaseSync, lane?: ScanLane): number => {
  const record = (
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
  return numberField(record, 'count');
};

// --- background discovery bookkeeping ---
// scan_discovery rows: kind 'host' = seen-suppressed candidate host,
// kind 'item' = seen RSS article, kind 'source' = per-source last run,
// kind 'flag' = unknown-brand Traficom article for the owner.

export interface ScanDiscoveryRow {
  detail: string;
  key: string;
  seenMs: number;
  source: string;
}

export const parseScanDiscoveryRow = (value: unknown): ScanDiscoveryRow => {
  const record = value as Record<string, unknown>;
  return {
    detail: stringField(record, 'detail'),
    key: stringField(record, 'key'),
    seenMs: numberField(record, 'seen_ms'),
    source: stringField(record, 'source'),
  };
};

export const upsertDiscoveryRow = (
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

export const getDiscoveryRow = (
  context: ServerContext,
  kind: string,
  key: string,
): ScanDiscoveryRow | undefined => {
  const db = openScanQueue(context);
  try {
    const record = db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          'WHERE kind = ? AND key = ?',
      )
      .get(kind, key);
    return record === undefined ? undefined : parseScanDiscoveryRow(record);
  } finally {
    db.close();
  }
};

export const markDiscoverySeen = (
  context: ServerContext,
  kind: string,
  key: string,
  detail: string,
  source: string,
): void => {
  const db = openScanQueue(context);
  try {
    upsertDiscoveryRow(
      db,
      kind,
      key,
      detail,
      source,
      context.dependencies.nowMilliseconds ?? Date.now(),
    );
  } finally {
    db.close();
  }
};

export const listDiscoveryRows = (
  context: ServerContext,
  kind: string,
): ScanDiscoveryRow[] => {
  const db = openScanQueue(context);
  try {
    return db
      .prepare(
        'SELECT key, detail, source, seen_ms FROM scan_discovery ' +
          'WHERE kind = ? ORDER BY seen_ms DESC',
      )
      .all(kind)
      .map(parseScanDiscoveryRow);
  } finally {
    db.close();
  }
};

export const pruneDiscoveryRows = (context: ServerContext): void => {
  const db = openScanQueue(context);
  try {
    db.prepare('DELETE FROM scan_discovery WHERE seen_ms < ?').run(
      (context.dependencies.nowMilliseconds ?? Date.now()) - DISCOVERY_PRUNE_MS,
    );
  } finally {
    db.close();
  }
};

// Owner review action behind `scan-queue review <host>`: stamps
// reviewed_ms on a done candidate/review row so the check warning
// clears. Returns false when no unreviewed row matched.
export const markScanReviewed = (
  context: ServerContext,
  host: string,
): boolean => {
  const db = openScanQueue(context);
  try {
    const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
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
