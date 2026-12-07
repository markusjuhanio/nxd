#!/usr/bin/env node
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { formatLocalDateTime, numberOrDash } from '../../core/pure/format.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  listScanReports,
  readScanReport,
  validScanReportSelector,
} from '../../core/scamwatch/reports.ts';

const USAGE = 'usage: scan-reports [id|latest]';
const LIST_LIMIT = 20;

// the summary is the last non-empty line of the review file; the
// rest is the body, minus the blank separator before it
const splitReviewSummary = (text: string) => {
  const lines = text.split('\n');

  let index = lines.length - 1;
  while (index >= 0 && lines[index] === '') {
    index--;
  }

  if (index < 0 || !lines[index].startsWith('summary:')) {
    return { body: text, summary: null };
  }

  const bodyLines = lines.slice(0, index);
  while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === '') {
    bodyLines.pop();
  }

  return {
    body: `${bodyLines.join('\n')}\n`,
    summary: `${lines[index]}\n`,
  };
};

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  if (
    args.length > 1 ||
    (args.length === 1 && !validScanReportSelector(args[0]))
  ) {
    throw new NxdError('usage', USAGE);
  }

  // no arg → the newest-first list
  if (args.length === 0) {
    const reports = listScanReports(ctx);
    if (reports.length === 0) {
      io.stdout.write('scan-reports · none\n');
      return 0;
    }

    const shown = reports.slice(0, LIST_LIMIT);
    const header =
      reports.length > shown.length
        ? `scan-reports · newest ${shown.length} of ${reports.length}`
        : `scan-reports · ${reports.length}`;

    io.stdout.write(`${header}\n`);
    for (const report of shown) {
      io.stdout.write(
        `  ${formatLocalDateTime(report.scannedAtMs)} · ${report.domain} · ${report.verdict} · ${report.outcome} · ${report.id.slice(0, 8)}\n`,
      );
    }
    return 0;
  }

  const detail = readScanReport(ctx, args[0]);
  const report = detail.report;

  // a stored review file prints verbatim: body, json path, summary
  if (detail.reviewText !== null) {
    const split = splitReviewSummary(detail.reviewText);
    const body = split.body.endsWith('\n') ? split.body : `${split.body}\n`;
    io.stdout.write(body);
    io.stdout.write(`json: ${report.jsonPath}\n\n`);
    io.stdout.write(split.summary ?? `summary: ${report.summary}\n`);
    return 0;
  }

  const row = createRowWriter(io, 10);
  io.stdout.write(`scan-reports ${report.id}\n`);
  row('error', report.error ?? '-');
  row('domain', report.domain);
  row('time', formatLocalDateTime(report.scannedAtMs));
  row('status', report.status);
  row('acus', numberOrDash(report.acusConsumed));
  row('cost', numberOrDash(report.onDemandUsage, '$'));
  row('summary', report.summary);
  row('json', report.jsonPath);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
