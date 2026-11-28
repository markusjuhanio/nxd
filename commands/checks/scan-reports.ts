#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { localYmdHms, padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  listScanReports,
  readScanReport,
  validScanReportSelector,
} from '../../core/scamwatch/reports.ts';

const USAGE = 'usage: scan-reports [id|latest]';
const LIST_LIMIT = 20;

const usageText = (value: null | number, prefix = ''): string =>
  value === null ? '-' : `${prefix}${value}`;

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

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  if (
    args.length > 1 ||
    (args.length === 1 && !validScanReportSelector(args[0]))
  ) {
    throw new NxdError('usage', USAGE);
  }
  if (args.length === 0) {
    const reports = listScanReports(ctx);
    if (reports.length === 0) {
      io.out.write('scan-reports · none\n');
      return 0;
    }
    const shown = reports.slice(0, LIST_LIMIT);
    const header =
      reports.length > shown.length
        ? `scan-reports · newest ${shown.length} of ${reports.length}`
        : `scan-reports · ${reports.length}`;
    io.out.write(`${header}\n`);
    for (const report of shown) {
      io.out.write(
        `  ${localYmdHms(report.scannedAtMs)} · ${report.domain} · ${report.verdict} · ${report.outcome} · ${report.id.slice(0, 8)}\n`,
      );
    }
    return 0;
  }

  const detail = readScanReport(ctx, args[0]);
  const report = detail.report;
  if (detail.reviewText !== null) {
    const split = splitReviewSummary(detail.reviewText);
    const body = split.body.endsWith('\n') ? split.body : `${split.body}\n`;
    io.out.write(body);
    io.out.write(`json: ${report.jsonPath}\n\n`);
    io.out.write(split.summary ?? `summary: ${report.summary}\n`);
    return 0;
  }

  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };
  io.out.write(`scan-reports ${report.id}\n`);
  row('error', report.error ?? '-');
  row('domain', report.domain);
  row('time', localYmdHms(report.scannedAtMs));
  row('status', report.status);
  row('acus', usageText(report.acusConsumed));
  row('cost', usageText(report.onDemandUsage, '$'));
  row('summary', report.summary);
  row('json', report.jsonPath);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
