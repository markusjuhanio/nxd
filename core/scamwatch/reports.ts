// core/scamwatch/reports.ts — read-only scan evidence views: list and
// inspect the JSON/review artifacts under ctx.scanDir. Each artifact
// stores its verdict once in a `result` block; artifacts written before
// that block existed are recalculated on every read, as before.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { validDomain } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { type DevinSession, parseSession, SESSION_ID_RE } from './scanner.ts';
import {
  asRecord,
  evaluateScanOutput,
  parseScanOutput,
  type ScanOutput,
  scanReviewSummary,
  type ScanStoredResult,
  scanText,
} from './verdicts.ts';

const invalidReport = (name: string, field: string): never => {
  throw new NxdError('invalid', `scan report invalid: ${name}: ${field}`);
};

const parseStoredResult = (
  name: string,
  value: unknown,
): ScanStoredResult | null => {
  if (value === undefined || value === null) {
    return null;
  }
  const obj = asRecord(value);
  if (obj === null) {
    invalidReport(name, 'result');
  }
  const rec = obj as Record<string, unknown>;
  const str = (field: string): string => {
    const fieldValue = rec[field];
    if (typeof fieldValue !== 'string') {
      invalidReport(name, `result.${field}`);
    }
    return fieldValue as string;
  };
  const outcome = str('outcome');
  if (!['error', 'legitimate', 'scam', 'unclear'].includes(outcome)) {
    invalidReport(name, 'result.outcome');
  }
  const verdict = str('verdict');
  if (!['candidate', 'failed', 'rejected', 'review'].includes(verdict)) {
    invalidReport(name, 'result.verdict');
  }
  return {
    outcome: outcome as ScanOutput['outcome'],
    reason: str('reason'),
    summary: str('summary'),
    verdict: verdict as ScanStoredResult['verdict'],
  };
};

const parseReportArtifact = (name: string, text: string, scanDir: string) => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    invalidReport(name, 'json');
  }
  const obj = asRecord(value);
  if (obj === null) {
    invalidReport(name, 'object');
  }
  const rec = obj as Record<string, unknown>;
  const str = (field: string): string => {
    const fieldValue = rec[field];
    if (typeof fieldValue !== 'string') {
      invalidReport(name, field);
    }
    return fieldValue as string;
  };
  const domain = str('input_domain');
  if (!validDomain(domain)) {
    invalidReport(name, 'input_domain');
  }
  const scannedAtMs = Date.parse(str('scanned_at'));
  if (!Number.isFinite(scannedAtMs)) {
    invalidReport(name, 'scanned_at');
  }
  let session: DevinSession;
  try {
    session = parseSession({ ...rec, url: rec.session_url });
  } catch {
    throw new NxdError('invalid', `scan report invalid: ${name}: session`);
  }
  if (`${session.session_id}.json` !== name) {
    invalidReport(name, 'session_id');
  }
  const base = {
    acusConsumed: session.acus_consumed,
    domain,
    id: session.session_id,
    jsonPath: join(scanDir, name),
    onDemandUsage: session.on_demand_usage,
    reviewPath: join(scanDir, `${session.session_id}.review.txt`),
    scannedAtMs,
    status:
      session.status_detail === ''
        ? session.status
        : `${session.status} ${session.status_detail}`,
  };
  const stored = parseStoredResult(name, rec.result);
  if (rec.structured_output === null) {
    const error = scanText(str('error'));
    if (error === '') {
      invalidReport(name, 'error');
    }
    return {
      ...base,
      error,
      outcome: stored?.outcome ?? 'error',
      reason: stored?.reason ?? error,
      summary: stored?.summary ?? 'scan failed; nothing was blocked',
      verdict: stored?.verdict ?? 'failed',
    };
  }
  let output: ScanOutput;
  try {
    output = parseScanOutput(rec.structured_output);
  } catch {
    throw new NxdError(
      'invalid',
      `scan report invalid: ${name}: structured_output`,
    );
  }
  if (!output.scan_complete) {
    invalidReport(name, 'structured_output.scan_complete');
  }
  if (stored !== null) {
    return {
      ...base,
      error: null,
      outcome: stored.outcome,
      reason: stored.reason,
      summary: stored.summary,
      verdict: stored.verdict,
    };
  }
  const evaluation = evaluateScanOutput(domain, output, scannedAtMs);
  return {
    ...base,
    error: null,
    outcome: output.outcome,
    reason: evaluation.reason,
    summary: scanReviewSummary(evaluation.verdict, output.outcome),
    verdict: evaluation.verdict,
  };
};

export const listScanReports = (ctx: ServerContext) => {
  let names: string[];
  try {
    names = readdirSync(ctx.scanDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  const reports = names
    .filter(
      (name) => name.endsWith('.json') && SESSION_ID_RE.test(name.slice(0, -5)),
    )
    .map((name) => {
      const text = readIfExists(join(ctx.scanDir, name));
      if (text === null) {
        throw new NxdError('invalid', `scan report invalid: ${name}: json`);
      }
      return parseReportArtifact(name, text, ctx.scanDir);
    });
  reports.sort(
    (a, b) => b.scannedAtMs - a.scannedAtMs || b.id.localeCompare(a.id),
  );
  return reports;
};

export const validScanReportSelector = (selector: string): boolean =>
  selector === 'latest' || SESSION_ID_RE.test(selector);

export const readScanReport = (ctx: ServerContext, selector: string) => {
  const reports = listScanReports(ctx);
  if (selector === 'latest' && reports.length === 0) {
    throw new NxdError('not-found', 'no scan reports');
  }
  const matches =
    selector === 'latest'
      ? reports.slice(0, 1)
      : reports.filter((report) => report.id.startsWith(selector));
  if (matches.length === 0) {
    throw new NxdError('not-found', `scan report not found: ${selector}`);
  }
  if (matches.length > 1) {
    throw new NxdError('invalid', `scan report id is ambiguous: ${selector}`);
  }
  const report = matches[0];
  if (report.error !== null) {
    return { report, reviewText: null };
  }
  const reviewText = readIfExists(report.reviewPath);
  if (reviewText === null) {
    throw new NxdError('failed', `scan review missing: ${report.id}`);
  }
  return { report, reviewText };
};
