#!/usr/bin/env node
// scan-queue.ts — root-only budget, queue and cost status for the private
// scanner. It never prints API credentials, full session URLs or submitted
// link text; the queue stores canonical hosts only.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { listScanEntries } from '../../core/lists/entries.ts';
import { canonicalizeScanHost } from '../../core/lists/host.ts';
import {
  formatFixedDecimals,
  formatLocalDate,
  formatLocalDateTime,
  stringOrDash,
} from '../../core/pure/format.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { markScanReviewed } from '../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../core/scamwatch/status.ts';

const USAGE = 'usage: scan-queue [review <host>]';

const timeOrDash = (ms: number): string =>
  ms === 0 ? '-' : formatLocalDateTime(ms);

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  if (args.length === 2 && args[0] === 'review') {
    const host = canonicalizeScanHost(args[1]);
    if (markScanReviewed(ctx, host)) {
      io.stdout.write(`reviewed ${host}\n`);
      return 0;
    }
    throw new NxdError('not-found', `not an unreviewed scan: ${host}`);
  }
  if (args.length !== 0) {
    throw new NxdError('usage', USAGE);
  }

  const status = scanQueueStatus(ctx);
  const row = createRowWriter(io, 12);
  io.stdout.write('scan-queue\n');
  row('scans 24h', `${status.dayScans}/${status.budgets.maxScansPerDay}`);
  row('scans 30d', `${status.monthScans}/${status.budgets.maxScansPerMonth}`);
  row(
    'acu 30d',
    `${formatFixedDecimals(status.monthAcu, 2)}/${formatFixedDecimals(status.budgets.maxAcuPerMonth, 2)}`,
  );
  row(
    'cost 30d',
    `$${formatFixedDecimals(status.monthCost, 2)} measured · unknown ${status.unknownUsage}`,
  );

  row('queued', String(status.counts.queued));
  row('scanning', String(status.counts.scanning));
  row('done', String(status.counts.done));
  row('errors', String(status.counts.error));

  const entries = listScanEntries(ctx).filter(
    (entry) => entry.state === 'active',
  );
  if (entries.length > 0) {
    io.stdout.write('entries:\n');
    for (const entry of entries) {
      io.stdout.write(
        `  ${entry.host} · ${stringOrDash(entry.brandKey)} · ` +
          `${entry.source} · expires ${formatLocalDate(entry.expiresMs)}\n`,
      );
    }
  }

  io.stdout.write('newest rows:\n');
  if (status.rows.length === 0) {
    io.stdout.write('  -\n');
  }
  for (const scan of status.rows) {
    io.stdout.write(
      `  ${scan.host} · ${scan.state} · ` +
        `${stringOrDash(scan.outcome)} · ` +
        `${stringOrDash(scan.verdict)} · ` +
        `${scan.source === '' ? 'manual' : scan.source} · ` +
        timeOrDash(scan.scanFinishedMs) +
        (scan.revalidateMs > 0
          ? ` · revalidates ${formatLocalDate(scan.revalidateMs)}`
          : '') +
        `\n`,
    );
    if (scan.state === 'error' && scan.error !== '') {
      io.stdout.write(`    ${scan.error}\n`);
    }
  }

  if (status.sources.length > 0 || status.flags.length > 0) {
    io.stdout.write('discovery:\n');
    for (const src of status.sources) {
      io.stdout.write(
        `  ${src.source} · ${src.seen} seen · ${src.queued} queued · ` +
          `${src.proposals} proposals\n`,
      );
    }
    for (const flag of status.flags.slice(0, 5)) {
      io.stdout.write(
        flag.detail === ''
          ? `  flag · ${flag.key}\n`
          : `  flag · ${flag.detail} — ${flag.key}\n`,
      );
    }
  }

  if (status.reviewCandidates.length > 0) {
    io.stdout.write('review:\n');
    for (const scan of status.reviewCandidates) {
      io.stdout.write(
        `  ${scan.host} · ${scan.source === '' ? 'manual' : scan.source} · ` +
          `${timeOrDash(scan.scanFinishedMs)}\n`,
      );
    }
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
