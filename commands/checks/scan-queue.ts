#!/usr/bin/env node
// scan-queue.ts — root-only budget, queue and cost status for the private
// scanner. It never prints API credentials, full session URLs or submitted
// link text; the queue stores canonical hosts only.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { fmtF, localYmdHms, padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { canonicalScanHost } from '../../core/scamwatch/intake.ts';
import {
  markScanReviewed,
  scanQueueStatus,
} from '../../core/scamwatch/queue.ts';

const USAGE = 'usage: scan-queue [review <host>]';

const timeOrDash = (ms: number): string => (ms === 0 ? '-' : localYmdHms(ms));

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  if (args.length === 2 && args[0] === 'review') {
    const host = canonicalScanHost(args[1]);
    if (markScanReviewed(ctx, host)) {
      io.out.write(`reviewed ${host}\n`);
      return 0;
    }
    throw new NxdError('not-found', `not an unreviewed candidate: ${host}`);
  }
  if (args.length !== 0) {
    throw new NxdError('usage', USAGE);
  }
  const status = scanQueueStatus(ctx);
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 12)} · ${value}\n`);
  };
  io.out.write('scan-queue\n');
  row('scans 24h', `${status.dayScans}/${status.budgets.maxScansPerDay}`);
  row('scans 30d', `${status.monthScans}/${status.budgets.maxScansPerMonth}`);
  row(
    'acu 30d',
    `${fmtF(status.monthAcu, 2)}/${fmtF(status.budgets.maxAcuPerMonth, 2)}`,
  );
  row(
    'cost 30d',
    `$${fmtF(status.monthCost, 2)} measured · unknown ${status.unknownUsage}`,
  );
  row('queued', String(status.counts.queued));
  row('scanning', String(status.counts.scanning));
  row('done', String(status.counts.done));
  row('errors', String(status.counts.error));
  io.out.write('newest rows:\n');
  if (status.rows.length === 0) {
    io.out.write('  -\n');
  }
  for (const scan of status.rows) {
    io.out.write(`  ${scan.host}\n`);
    row('state', scan.state);
    row('outcome', scan.outcome || '-');
    row('verdict', scan.verdict || '-');
    row('source', scan.source === '' ? '-' : scan.source);
    row('reports', String(scan.reportCount));
    row('scan time', timeOrDash(scan.scanFinishedMs));
    row('cache until', timeOrDash(scan.cacheUntilMs));
    row(
      'session',
      scan.sessionId === '' ? '-' : `${scan.sessionId.slice(0, 12)}…`,
    );
    row('acu', scan.acus === null ? '-' : fmtF(scan.acus, 2));
    row('cost', scan.cost === null ? '-' : `$${fmtF(scan.cost, 2)}`);
    row('error', scan.error || '-');
  }
  if (status.sources.length > 0 || status.flags.length > 0) {
    io.out.write('discovery:\n');
    for (const src of status.sources) {
      io.out.write(
        `  ${src.source} · ${src.seen} seen · ${src.queued} queued · ` +
          `${src.proposals} proposals\n`,
      );
    }
    for (const flag of status.flags.slice(0, 5)) {
      io.out.write(
        flag.detail === ''
          ? `  flag · ${flag.key}\n`
          : `  flag · ${flag.detail} — ${flag.key}\n`,
      );
    }
  }
  if (status.reviewCandidates.length > 0) {
    io.out.write('review:\n');
    for (const scan of status.reviewCandidates) {
      io.out.write(
        `  ${scan.host} · ${scan.source === '' ? 'user' : scan.source} · ` +
          `${timeOrDash(scan.scanFinishedMs)}\n`,
      );
    }
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
