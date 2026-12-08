#!/usr/bin/env node
// scan-domain.ts — intake one bare host or URL for the private scanner.
// Only the canonical host is kept. The command uses free prechecks, the
// exact-host cache and the root-only queue; scan results write review
// evidence, and a candidate verdict publishes an expiring scan_entries
// block automatically.
import { join } from 'node:path';

import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { ScanPrecheck } from '../../core/scamwatch/intake.ts';
import type { ScanQueueRow } from '../../core/scamwatch/queue.ts';
import type { ScanAttemptSuccess } from '../../core/scamwatch/scanner.ts';

import { listScanEntries } from '../../core/lists/entries.ts';
import {
  formatLocalDateTime,
  numberOrDash,
  stringOrDash,
} from '../../core/pure/format.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { submitScan } from '../../core/scamwatch/submit.ts';
import { processScanQueue } from '../../core/scamwatch/worker.ts';

const USAGE = 'usage: scan-domain <domain-or-url>';

// the answer text per precheck kind; 'none' prints nothing
const PRECHECK_TEXT: Record<Exclude<ScanPrecheck, 'none'>, string> = {
  blocked: 'host is already blocked',
  nonexistent: 'host does not exist',
  official: 'host is official',
  whitelisted: 'host is whitelisted',
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  if (args.length !== 1 || args[0] === '') {
    throw new NxdError('usage', USAGE);
  }

  const submission = await submitScan(ctx, args[0]);
  const row = createRowWriter(io, 12);
  const precheck = (kind: ScanPrecheck) => {
    if (kind !== 'none') {
      row('answer', PRECHECK_TEXT[kind]);
    }
  };

  // set while handling the submission so the closing line is accurate
  let published = false;
  let alreadyBlocked = false;

  const scanRows = (result: ScanAttemptSuccess) => {
    row('verdict', result.evaluation.verdict);
    row('reason', result.evaluation.reason);
    row('outcome', result.output.outcome);
    row('confidence', result.output.confidence);
    row('acus', numberOrDash(result.acusConsumed));
    row('cost', numberOrDash(result.onDemandUsage, '$'));
    row('brand', result.evaluation.brandKey ?? '-');
    row('evidence', stringOrDash(result.evidenceText));
    row('json', result.jsonPath);
    row('review', result.reviewPath);

    if (result.evaluation.verdict === 'review') {
      io.stdout.write('review verdict: joins the scan-queue review list\n');
    }

    if (result.evaluation.proposedLines.length > 0) {
      io.stdout.write('proposed entry:\n');
      for (const line of result.evaluation.proposedLines) {
        io.stdout.write(`${line}\n`);
      }
      io.stdout.write(
        'candidate verdicts publish a 7-day scan_entries block ' +
          'automatically; make it permanent with a ||domain^ line in ' +
          'core/lists/custom/nxd-threat.txt\n',
      );
    }
  };

  const errorRows = (queueRow: ScanQueueRow) => {
    row('answer', 'scan error');
    row('error', stringOrDash(queueRow.error));
    row('acus', numberOrDash(queueRow.acus));
    row('cost', numberOrDash(queueRow.cost, '$'));

    if (queueRow.sessionId !== '') {
      row('json', join(ctx.scanDir, `${queueRow.sessionId}.json`));
    }
  };

  io.stdout.write(`scan-domain ${submission.host}\n`);

  switch (submission.kind) {
    case 'blocked':
    case 'nonexistent':
    case 'official':
    case 'whitelisted':
      alreadyBlocked = submission.kind === 'blocked';
      precheck(submission.kind);
      break;
    case 'cached':
      row('answer', 'reused cached scan result');
      row('outcome', stringOrDash(submission.row.outcome));
      row('verdict', stringOrDash(submission.row.verdict));
      row('cache until', formatLocalDateTime(submission.row.cacheUntilMs));
      break;
    case 'active':
      row(
        'answer',
        submission.row.state === 'scanning'
          ? 'scan is already running'
          : 'scan is already queued',
      );
      row('reports', String(submission.row.reportCount));
      break;
    case 'backoff':
      row('answer', 'scan failed recently; retry later');
      row('error', stringOrDash(submission.row.error));
      break;
    case 'queue-full':
      row('answer', 'queue is full; scan was not stored');
      break;
    case 'seen':
    case 'queued': {
      const worker = await processScanQueue(ctx);
      // the worker's result for this host prints its own rows;
      // every other outcome reports the scan is queued, with a
      // detail row when the worker explains why
      const queued = (detail?: string) => {
        row('answer', 'scan is queued');
        if (detail !== undefined) {
          row('detail', detail);
        }
      };
      switch (worker.kind) {
        case 'scanned':
          if (worker.host === submission.host) {
            scanRows(worker.result);
            // the publish ran inside the worker; read the entry back so the
            // closing line tells the truth even when it was skipped or failed
            published = listScanEntries(ctx).some(
              (entry) =>
                entry.host === submission.host &&
                entry.state === 'active' &&
                entry.source === 'scan',
            );
          } else {
            queued('an older queued scan was processed first');
          }
          break;
        case 'scan-error':
          if (worker.host === submission.host) {
            errorRows(worker.row);
          } else {
            queued('an older queued scan was processed first');
          }
          break;
        case 'precheck':
          if (worker.host === submission.host) {
            alreadyBlocked = worker.precheck === 'blocked';
            precheck(worker.precheck);
          } else {
            queued('an older queued scan was processed first');
          }
          break;
        case 'busy':
          queued('another scan worker is active');
          break;
        case 'budget':
          queued('scan budget is exhausted; the row stays queued');
          break;
        case 'none':
          queued();
          break;
      }
      break;
    }
  }

  let closing: string;
  if (published) {
    closing = 'candidate verdict published a 7-day scan_entries block\n';
  } else if (alreadyBlocked) {
    closing = 'the existing block stays\n';
  } else {
    closing = 'nothing was blocked\n';
  }
  io.stdout.write(closing);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
