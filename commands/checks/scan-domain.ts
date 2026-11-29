#!/usr/bin/env node
// scan-domain.ts — intake one bare host or URL for the private scanner.
// Only the canonical host is kept. The command uses free prechecks, the
// exact-host cache and the root-only queue; scan results write review
// evidence, and a candidate verdict publishes an expiring scan_entries
// block automatically (roadmap 6d-2).
import { join } from 'node:path';

import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { ScanPrecheck } from '../../core/scamwatch/intake.ts';
import type { ScanQueueRow } from '../../core/scamwatch/queue.ts';
import type { ScanAttemptSuccess } from '../../core/scamwatch/scanner.ts';

import { scanEntryList } from '../../core/lists/entries.ts';
import { localYmdHms, padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { processScanQueue, submitScan } from '../../core/scamwatch/queue.ts';

const USAGE = 'usage: scan-domain <domain-or-url>';

const money = (value: null | number): string =>
  value === null ? '-' : `$${value}`;

const numberText = (value: null | number): string =>
  value === null ? '-' : String(value);

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length !== 1 || args[0] === '') {
    throw new NxdError('usage', USAGE);
  }
  const submission = await submitScan(ctx, args[0]);
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 12)} · ${value}\n`);
  };
  const precheck = (kind: ScanPrecheck) => {
    if (kind === 'blocked') {
      row('answer', 'host is already blocked');
    } else if (kind === 'official') {
      row('answer', 'host is official');
    } else if (kind === 'nonexistent') {
      row('answer', 'host does not exist');
    } else if (kind === 'whitelisted') {
      row('answer', 'host is whitelisted');
    }
  };
  let published = false;
  let alreadyBlocked = false;
  const scanRows = (result: ScanAttemptSuccess) => {
    row('verdict', result.evaluation.verdict);
    row('reason', result.evaluation.reason);
    row('outcome', result.output.outcome);
    row('confidence', result.output.confidence);
    row('acus', numberText(result.acusConsumed));
    row('cost', money(result.onDemandUsage));
    row('brand', result.evaluation.brandKey ?? '-');
    row('evidence', result.evidenceText || '-');
    row('json', result.jsonPath);
    row('review', result.reviewPath);
    if (result.evaluation.verdict === 'review') {
      io.out.write('review verdict: joins the scan-queue review list\n');
    }
    if (result.evaluation.proposedLines.length > 0) {
      io.out.write('proposed entry:\n');
      for (const line of result.evaluation.proposedLines) {
        io.out.write(`${line}\n`);
      }
      io.out.write(
        'candidate verdicts publish a 7-day scan_entries block ' +
          'automatically; make it permanent with a ||domain^ line in ' +
          'core/lists/custom/nxd-threat.txt\n',
      );
    }
  };
  const errorRows = (queueRow: ScanQueueRow) => {
    row('answer', 'scan error');
    row('error', queueRow.error || '-');
    row('acus', numberText(queueRow.acus));
    row('cost', money(queueRow.cost));
    if (queueRow.sessionId !== '') {
      row('json', join(ctx.scanDir, `${queueRow.sessionId}.json`));
    }
  };

  io.out.write(`scan-domain ${submission.host}\n`);
  if (
    submission.kind === 'blocked' ||
    submission.kind === 'official' ||
    submission.kind === 'nonexistent' ||
    submission.kind === 'whitelisted'
  ) {
    alreadyBlocked = submission.kind === 'blocked';
    precheck(submission.kind);
  } else if (submission.kind === 'cached') {
    row('answer', 'reused cached scan result');
    row('outcome', submission.row.outcome || '-');
    row('verdict', submission.row.verdict || '-');
    row('cache until', localYmdHms(submission.row.cacheUntilMs));
  } else if (submission.kind === 'active') {
    row(
      'answer',
      submission.row.state === 'scanning'
        ? 'scan is already running'
        : 'scan is already queued',
    );
    row('reports', String(submission.row.reportCount));
  } else if (submission.kind === 'backoff') {
    row('answer', 'scan failed recently; retry later');
    row('error', submission.row.error || '-');
  } else if (submission.kind === 'queue-full') {
    row('answer', 'queue is full; scan was not stored');
  } else {
    const worker = await processScanQueue(ctx);
    if (worker.kind === 'scanned' && worker.host === submission.host) {
      scanRows(worker.result);
      // the publish ran inside the worker; read the entry back so the
      // closing line tells the truth even when it was skipped or failed
      published = scanEntryList(ctx).some(
        (entry) =>
          entry.host === submission.host &&
          entry.state === 'active' &&
          entry.source === 'scan',
      );
    } else if (
      worker.kind === 'scan-error' &&
      worker.host === submission.host
    ) {
      errorRows(worker.row);
    } else if (worker.kind === 'precheck' && worker.host === submission.host) {
      alreadyBlocked = worker.precheck === 'blocked';
      precheck(worker.precheck);
    } else {
      row('answer', 'scan is queued');
      if (worker.kind === 'busy') {
        row('detail', 'another scan worker is active');
      } else if (worker.kind === 'budget') {
        row('detail', 'scan budget is exhausted; the row stays queued');
      } else if (
        worker.kind === 'precheck' ||
        worker.kind === 'scan-error' ||
        worker.kind === 'scanned'
      ) {
        row('detail', 'an older queued scan was processed first');
      }
    }
  }
  io.out.write(
    published
      ? 'candidate verdict published a 7-day scan_entries block\n'
      : alreadyBlocked
        ? 'the existing block stays\n'
        : 'nothing was blocked\n',
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
