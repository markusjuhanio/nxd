// core/checks/scan-queue.ts — private scan intake, exact-host cache,
// SQLite queue, one-worker scan selection, and local cost budgets. The
// queue stores canonical hosts only; submitted URL paths, query strings,
// fragments, and userinfo never reach the database or the scanner.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';
import type {
  ScanAttemptSuccess,
  ScanEvaluation,
  ScanOutput,
} from './scam-scan.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { blocklistMask } from '../cdb/decide.ts';
import { whitelistRules } from '../lists/whitelist.ts';
import { validDomain } from '../pure/validate.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import { readIfExists, withFileLock } from '../runtime/fsx.ts';
import { digOut } from './probes.ts';
import { sameOrBelow, SCAM_BRANDS, scanDomainAttempt } from './scam-scan.ts';

const DAY_MS = 24 * 3600 * 1000;
const ERROR_BACKOFF_MS = 15 * 60 * 1000;
const LOCK_BUSY = 'scan worker is busy';
const MAX_QUEUED_ROWS = 100;
const MAX_SCAN_ACU = 3;
const MONTH_MS = 30 * DAY_MS;
const QUEUED_EXPIRY_MS = 7 * DAY_MS;
const STALE_SCANNING_MS = 20 * 60 * 1000;

const TWO_PART_SUFFIXES = new Set([
  'ac.uk',
  'co.jp',
  'co.nz',
  'co.uk',
  'com.au',
  'com.br',
  'com.mx',
  'gov.uk',
  'net.au',
  'org.au',
  'org.uk',
]);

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
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scan_queue_state_lane_created
  ON scan_queue (state, lane, created_ms);
CREATE INDEX IF NOT EXISTS scan_queue_started
  ON scan_queue (scan_started_ms);
CREATE INDEX IF NOT EXISTS scan_queue_budget_started
  ON scan_queue (budget_host, scan_started_ms);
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
  'cost, error, created_ms, updated_ms';

export type ScanLane = 'background' | 'user';
export type ScanQueueState = 'done' | 'error' | 'queued' | 'scanning';
export type ScanPrecheck =
  'blocked' | 'none' | 'nonexistent' | 'official' | 'whitelisted';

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
  scanFinishedMs: number;
  scanStartedMs: number;
  sessionId: string;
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
  | { host: string; kind: 'queue-full' }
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

export interface ScanQueueStatus {
  budgets: ScanBudgets;
  counts: Record<ScanQueueState, number>;
  dayScans: number;
  monthAcu: number;
  monthCost: number;
  monthScans: number;
  rows: ScanQueueRow[];
  unknownUsage: number;
}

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
    scanFinishedMs: num(r.scan_finished_ms, 'scan_finished_ms'),
    scanStartedMs: num(r.scan_started_ms, 'scan_started_ms'),
    sessionId: txt(r.session_id, 'session_id'),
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

// Canonical intake happens before every other step. A URL contributes only
// its hostname; bare input must already be a plain host. The fixed error
// text deliberately does not echo the submitted string.
export const canonicalScanHost = (input: string): string => {
  const trimmed = input.trim();
  let host: string;
  if (trimmed === '') {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname;
    } catch {
      throw new NxdError('invalid', 'invalid domain or url');
    }
  } else {
    host = trimmed;
  }
  host = host.toLowerCase().replace(/\.$/, '');
  const ipText =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIP(ipText) !== 0 || !validDomain(host)) {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  return host;
};

// Pilot approximation of a registrable domain: the last two labels, or the
// last three for a small explicit list of common two-part public suffixes.
export const scanBudgetHost = (host: string): string => {
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const count = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-count).join('.');
};

// Cheap local answers in the plan's fixed order — a whitelist allow beats
// every deny and scan. Only a clear NXDOMAIN is conclusive; every resolver
// failure or parse miss is inconclusive.
export const scanPrecheck = async (
  ctx: ServerContext,
  host: string,
): Promise<ScanPrecheck> => {
  if (
    whitelistRules(ctx).some((rule) =>
      rule.below ? sameOrBelow(host, rule.name) : host === rule.name,
    )
  ) {
    return 'whitelisted';
  }
  try {
    const cdb = currentCdb(ctx, 'blocklist.cdb');
    if (blocklistMask(cdb, host) !== 0) {
      return 'blocked';
    }
  } catch {
    // A missing or unreadable bundle disables only this cost-saving precheck.
  }
  if (
    SCAM_BRANDS.some((brand) =>
      brand.officialDomains.some((official) => sameOrBelow(host, official)),
    )
  ) {
    return 'official';
  }
  const out = await digOut(ctx, ['+time=3', '+tries=1', '@127.0.0.1', host]);
  if (/status: NXDOMAIN\b/.test(out)) {
    return 'nonexistent';
  }
  return 'none';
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

// Submit one canonical host after free answers, exact-host cache reuse,
// active-row dedupe, and same-host error backoff. A full queue is reported
// without storing the host.
export const submitScan = async (
  ctx: ServerContext,
  input: string,
): Promise<ScanSubmitResult> => {
  const host = canonicalScanHost(input);
  const precheck = await scanPrecheck(ctx, host);
  if (precheck !== 'none') {
    return { host, kind: precheck };
  }
  const nowMs = ctx.nowMs ?? Date.now();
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
      db.prepare(
        'UPDATE scan_queue SET report_count = report_count + 1, updated_ms = ? WHERE host = ?',
      ).run(nowMs, host);
      return { host, kind: 'active', row: getRow(db, host) as ScanQueueRow };
    }
    if (existing !== undefined && existing.state === 'error') {
      const finished = Math.max(existing.scanFinishedMs, existing.updatedMs);
      if (nowMs - finished < ERROR_BACKOFF_MS) {
        return { host, kind: 'backoff', row: existing };
      }
    }
    if (existing === undefined || existing.state !== 'queued') {
      const countRow = db
        .prepare(
          "SELECT COUNT(*) AS count FROM scan_queue WHERE state = 'queued'",
        )
        .get() as Record<string, unknown>;
      if (num(countRow.count, 'count') >= MAX_QUEUED_ROWS) {
        return { host, kind: 'queue-full' };
      }
    }
    if (existing === undefined) {
      db.prepare(
        'INSERT INTO scan_queue (' +
          'host, budget_host, lane, state, outcome, verdict, report_count, ' +
          'scan_started_ms, scan_finished_ms, cache_until_ms, session_id, acus, ' +
          'cost, error, created_ms, updated_ms' +
          ") VALUES (?, ?, 'user', 'queued', '', '', 1, 0, 0, 0, '', NULL, NULL, '', ?, ?)",
      ).run(host, budgetHost, nowMs, nowMs);
    } else {
      db.prepare(
        'UPDATE scan_queue SET budget_host = ?, lane = ?, state = ?, outcome = ?, ' +
          'verdict = ?, report_count = report_count + 1, scan_started_ms = 0, ' +
          'scan_finished_ms = 0, cache_until_ms = 0, session_id = ?, acus = NULL, ' +
          'cost = NULL, error = ?, created_ms = ?, updated_ms = ? WHERE host = ?',
      ).run(budgetHost, 'user', 'queued', '', '', '', '', nowMs, nowMs, host);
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
      ? 24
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
          const nowMs = ctx.nowMs ?? Date.now();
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
            const precheck = await scanPrecheck(ctx, row.host);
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
              const finishMs = ctx.nowMs ?? Date.now();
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
              const finishMs = ctx.nowMs ?? Date.now();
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
  const nowMs = ctx.nowMs ?? Date.now();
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
    return {
      budgets: readScanBudgets(ctx),
      counts,
      dayScans: scanCountSince(db, nowMs - DAY_MS),
      monthAcu: month.acu,
      monthCost: month.cost,
      monthScans: scanCountSince(db, nowMs - MONTH_MS),
      rows: listRows(db, 10),
      unknownUsage: month.unknown,
    };
  } finally {
    db.close();
  }
};
