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
  budgetAllowsScan,
  getScanQueueRow,
  openScanQueue,
  parseScanQueueRow,
  QUEUED_EXPIRY_MS,
  readScanBudgets,
  recordScanStart,
  recordScanUsage,
  SCAN_QUEUE_COLUMNS,
  type ScanQueueRow,
  type ScanWorkerResult,
  STALE_SCANNING_MS,
  WORKER_BUSY_MESSAGE,
} from './queue.ts';
import { scanDomainAttempt } from './scanner.ts';

const scanErrorText = (context: ServerContext, err: unknown): string => {
  let text = Array.from(errorText(err).split('\n', 1)[0], (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127 ? ' ' : character;
  })
    .join('')
    .trim()
    .slice(0, 160);

  const env = parseEnvironmentFile(readIfExists(context.devinApiEnv) ?? '');
  for (const secret of [env.DEVIN_API_KEY, env.DEVIN_ORG_ID]) {
    if (secret !== undefined && secret !== '') {
      text = text.split(secret).join('[redacted]');
    }
  }

  return text === '' ? 'scan failed' : text;
};

const markScanError = (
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

  return getScanQueueRow(db, host) as ScanQueueRow;
};

const markScanDone = (
  db: DatabaseSync,
  host: string,
  nowMs: number,
  result: ScanAttemptSuccess,
): ScanQueueRow => {
  const cacheTtlHours =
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
    cacheTtlHours === 0 ? 0 : nowMs + cacheTtlHours * 3600 * 1000,
    result.sessionId,
    result.acusConsumed,
    result.onDemandUsage,
    nowMs,
    host,
  );

  return getScanQueueRow(db, host) as ScanQueueRow;
};

// Process at most one queued row under the scanDir pid lock. The lock is
// non-blocking: an overlapping cron or inline caller gets 'busy' instead of
// piling up behind the active worker.
export const processScanQueue = async (
  context: ServerContext,
): Promise<ScanWorkerResult> => {
  mkdirSync(context.scanDir, { recursive: true });
  chmodSync(context.scanDir, 0o700);
  try {
    return await withFileLock(
      context,
      join(context.scanDir, '.worker.lock'),
      { busy: WORKER_BUSY_MESSAGE, waitMs: 0 },
      async () => {
        const db = openScanQueue(context);
        try {
          const nowMs = context.dependencies.nowMilliseconds ?? Date.now();
          db.prepare(
            "UPDATE scan_queue SET state = 'error', scan_finished_ms = ?, " +
              "cache_until_ms = 0, error = 'scan worker timed out', updated_ms = ? " +
              "WHERE state = 'scanning' AND scan_started_ms > 0 AND scan_started_ms < ?",
          ).run(nowMs, nowMs, nowMs - STALE_SCANNING_MS);
          db.prepare(
            "DELETE FROM scan_queue WHERE state = 'queued' AND created_ms < ?",
          ).run(nowMs - QUEUED_EXPIRY_MS);

          const queuedRows = db
            .prepare(
              `SELECT ${SCAN_QUEUE_COLUMNS} FROM scan_queue WHERE state = 'queued' ` +
                "ORDER BY CASE lane WHEN 'user' THEN 0 ELSE 1 END, created_ms ASC",
            )
            .all()
            .map(parseScanQueueRow);
          if (queuedRows.length === 0) {
            return { kind: 'none' };
          }

          const budgets = readScanBudgets(context);
          let skippedByBudget: ScanQueueRow | undefined;
          let skippedByPrecheck:
            { host: string; precheck: ScanPrecheck } | undefined;
          for (const row of queuedRows) {
            let precheck = await scanPrecheck(context, row.host);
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
                  await closeScanEntryAfterRevalidation(context, row.host);
                } catch {
                  // close failure → the entry expires on schedule
                }
                skippedByPrecheck ??= { host: row.host, precheck };
                continue;
              }
            }

            if (precheck !== 'none') {
              db.prepare('DELETE FROM scan_queue WHERE host = ?').run(row.host);
              skippedByPrecheck ??= { host: row.host, precheck };
              continue;
            }

            if (!budgetAllowsScan(db, row, budgets, nowMs)) {
              skippedByBudget ??= row;
              continue;
            }

            const attemptId = recordScanStart(db, row, nowMs);
            db.prepare(
              "UPDATE scan_queue SET state = 'scanning', scan_started_ms = ?, " +
                'scan_finished_ms = 0, cache_until_ms = 0, session_id = ?, acus = NULL, ' +
                "cost = NULL, error = '', outcome = '', verdict = '', updated_ms = ? WHERE host = ?",
            ).run(nowMs, '', nowMs, row.host);

            try {
              const scanAttempt = await scanDomainAttempt(context, row.host);
              const finishMs =
                context.dependencies.nowMilliseconds ?? Date.now();

              recordScanUsage(
                db,
                attemptId,
                scanAttempt.acusConsumed,
                scanAttempt.onDemandUsage,
              );

              if (scanAttempt.ok) {
                if (scanAttempt.output.outcome === 'error') {
                  markScanError(db, row.host, finishMs, 'scan outcome error', {
                    acus: scanAttempt.acusConsumed,
                    cost: scanAttempt.onDemandUsage,
                    sessionId: scanAttempt.sessionId,
                  });
                  db.prepare(
                    'UPDATE scan_queue SET outcome = ?, verdict = ? WHERE host = ?',
                  ).run(
                    scanAttempt.output.outcome,
                    scanAttempt.evaluation.verdict,
                    row.host,
                  );
                  return {
                    host: row.host,
                    kind: 'scan-error',
                    row: getScanQueueRow(db, row.host) as ScanQueueRow,
                  };
                }

                const doneRow = markScanDone(
                  db,
                  row.host,
                  finishMs,
                  scanAttempt,
                );

                // a candidate verdict publishes itself; a revalidation
                // reject closes the entry early. Both are best-effort:
                // a missed publish shows up in scan-review, an unclosed
                // entry just expires on schedule.
                if (scanAttempt.evaluation.verdict === 'candidate') {
                  try {
                    await publishScanEntry(context, {
                      brandKey: scanAttempt.evaluation.brandKey ?? '',
                      firstSeenMs: row.createdMs,
                      host: row.host,
                      sessionId: scanAttempt.sessionId,
                    });
                  } catch {
                    // publish failure → the row stays an unreviewed candidate
                  }
                } else if (
                  doneRow.revalidateMs > 0 &&
                  scanAttempt.evaluation.verdict === 'rejected'
                ) {
                  try {
                    await closeScanEntryAfterRevalidation(context, row.host);
                  } catch {
                    // close failure → the entry expires on schedule
                  }
                }
                return {
                  host: row.host,
                  kind: 'scanned',
                  result: scanAttempt,
                  row: doneRow,
                };
              }

              const failedRow = markScanError(
                db,
                row.host,
                finishMs,
                scanAttempt.error,
                {
                  acus: scanAttempt.acusConsumed,
                  cost: scanAttempt.onDemandUsage,
                  sessionId: scanAttempt.sessionId,
                },
              );
              return {
                host: row.host,
                kind: 'scan-error',
                row: failedRow,
              };
            } catch (err) {
              const finishMs =
                context.dependencies.nowMilliseconds ?? Date.now();
              const failedRow = markScanError(
                db,
                row.host,
                finishMs,
                scanErrorText(context, err),
              );
              return {
                host: row.host,
                kind: 'scan-error',
                row: failedRow,
              };
            }
          }

          if (skippedByBudget !== undefined) {
            return { host: skippedByBudget.host, kind: 'budget' };
          }

          if (skippedByPrecheck !== undefined) {
            return {
              host: skippedByPrecheck.host,
              kind: 'precheck',
              precheck: skippedByPrecheck.precheck,
            };
          }

          return { kind: 'none' };
        } finally {
          db.close();
        }
      },
    );
  } catch (err) {
    if (err instanceof NxdError && err.message === WORKER_BUSY_MESSAGE) {
      return { kind: 'busy' };
    }
    throw err;
  }
};
