import type { DatabaseSync } from 'node:sqlite';

// core/scamwatch/worker.ts — scan queue worker: picks one queued row,
// runs the Devin scan attempt under the scanDir pid lock, and marks the
// row done or error. At most one row per call; an overlapping caller
// gets 'busy' instead of piling up behind the active worker.
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';
import type { ScanPrecheck } from './intake.ts';
import type { ScanAttemptSuccess } from './scanner.ts';

import {
  closeScanEntryAfterRevalidation,
  publishScanEntry,
} from '../lists/entries.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import { readIfExists, withFileLock } from '../runtime/fsx.ts';
import { scanPrecheck } from './intake.ts';
import {
  budgetAllows,
  getRow,
  LOCK_BUSY,
  openScanQueue,
  QUEUED_EXPIRY_MS,
  readScanBudgets,
  recordScanStart,
  recordScanUsage,
  rowOf,
  SCAN_ROW_FIELDS,
  type ScanQueueRow,
  type ScanWorkerResult,
  STALE_SCANNING_MS,
} from './queue.ts';
import { scanDomainAttempt } from './scanner.ts';

const shortError = (ctx: ServerContext, err: unknown): string => {
  let text = Array.from(errorText(err).split('\n', 1)[0], (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 || code === 127 ? ' ' : ch;
  })
    .join('')
    .trim()
    .slice(0, 160);

  const env = parseEnvironmentFile(readIfExists(ctx.devinApiEnv) ?? '');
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
          const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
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
                  await closeScanEntryAfterRevalidation(ctx, row.host);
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
              const finishMs = ctx.dependencies.nowMilliseconds ?? Date.now();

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

                // a candidate verdict publishes itself; a revalidation
                // reject closes the entry early. Both are best-effort:
                // a missed publish shows up in scan-review, an unclosed
                // entry just expires on schedule.
                if (attempt.evaluation.verdict === 'candidate') {
                  try {
                    await publishScanEntry(ctx, {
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
                    await closeScanEntryAfterRevalidation(ctx, row.host);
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
              const finishMs = ctx.dependencies.nowMilliseconds ?? Date.now();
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
