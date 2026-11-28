#!/usr/bin/env node
// scan-queue.ts — root-only budget, queue and cost status for the private
// scanner. It never prints API credentials, full session URLs or submitted
// link text; the queue stores canonical hosts only.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { scanQueueStatus } from '../../core/checks/scan-queue.ts';
import { fmtF, localYmdHms, padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: scan-queue';

const timeOrDash = (ms: number): string => (ms === 0 ? '-' : localYmdHms(ms));

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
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
    return 0;
  }
  for (const scan of status.rows) {
    io.out.write(`  ${scan.host}\n`);
    row('state', scan.state);
    row('outcome', scan.outcome || '-');
    row('verdict', scan.verdict || '-');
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
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
