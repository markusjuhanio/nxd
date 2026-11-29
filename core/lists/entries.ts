// core/lists/entries.ts — scan_entries rows: expiring threat blocks
// the blocklistEntries generator emits (roadmap 6d-1, decision
// docs/plans/decisions/2026-11-27-zero-day-scam-detection.md; shipped
// as scam_entries/scam-entries, renamed block_entries/block-entries,
// then scan_entries/scan-entries 2026-11-28 — the scan-* command
// family name won). 6d-2 adds the pipeline writers: scanEntryPublish
// (a candidate verdict auto-publishes, source 'scan') and
// scanEntryRevalidationClose (a rejected rescan closes early).
// add/remove are writeStore + publishBlocklistCdb like lists-update's
// tail; sweepScanEntries is the scan-worker cron's expiry pass — it
// only writes and republishes when an active row just went past expiry.
// The official-brand guard reads the scam brand table — the only
// lists → scamwatch edge, kept because "never block a real company's
// domain" is a service-wide rule, not a scan detail.
import type { ServerContext } from '../runtime/context.ts';

import { NxdError } from '../runtime/errors.ts';
import { officialScanHost, SCAM_BRANDS } from '../scamwatch/verdicts.ts';
import {
  closeScanEntryRow,
  countExpiredScanEntries,
  expireScanEntryRows,
  listScanEntryRows,
  openStore,
  readStore,
  type ScanEntryRow,
  upsertScanEntryRow,
} from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { canonicalScanHost } from './host.ts';
import { whitelistHit, whitelistRules } from './whitelist.ts';

const DAY_MS = 24 * 3600 * 1000;
export const SCAN_ENTRY_DEFAULT_DAYS = 7;
export const SCAN_ENTRY_MAX_DAYS = 365;

export interface ScanEntryAddResult {
  existed: boolean;
  row: ScanEntryRow;
}

export const scanEntryList = (ctx: ServerContext): ScanEntryRow[] => {
  return readStore(ctx.dataDb, listScanEntryRows) ?? [];
};

const publishBlocklist = async (ctx: ServerContext): Promise<void> => {
  const db = openStore(ctx.dataDb);
  try {
    await publishBlocklistCdb(ctx, db);
  } finally {
    db.close();
  }
};

// The guards every writer shares: canonical host, never an official
// brand domain or a whitelisted name, known brand key, sane day count.
const scanEntryChecked = (
  ctx: ServerContext,
  input: string,
  brandKey: string,
  days: number,
): { brandKey: string; days: number; host: string } => {
  const host = canonicalScanHost(input);
  if (officialScanHost(host)) {
    throw new NxdError('invalid', 'official brand domain');
  }
  if (whitelistHit(whitelistRules(ctx), host)) {
    throw new NxdError('invalid', 'whitelisted domain');
  }
  if (brandKey !== '' && !SCAM_BRANDS.some((brand) => brand.key === brandKey)) {
    throw new NxdError('invalid', `unknown brand key: ${brandKey}`);
  }
  if (!Number.isInteger(days) || days < 1 || days > SCAN_ENTRY_MAX_DAYS) {
    throw new NxdError(
      'invalid',
      `days must be a whole number 1-${SCAN_ENTRY_MAX_DAYS}`,
    );
  }
  return { brandKey, days, host };
};

// Manual add (the command's path). Refuses the two names a block must
// never hit: a seed brand's official domain and a whitelisted name.
export const scanEntryAdd = async (
  ctx: ServerContext,
  input: string,
  brandKey: string,
  days: number,
): Promise<ScanEntryAddResult> => {
  const checked = scanEntryChecked(ctx, input, brandKey, days);
  const nowMs = ctx.nowMs ?? Date.now();
  const result = await writeStore(
    ctx,
    (db) => {
      const existed =
        db
          .prepare('SELECT 1 AS x FROM scan_entries WHERE host = ?')
          .get(checked.host) !== undefined;
      const row: ScanEntryRow = {
        brandKey: checked.brandKey,
        expiresMs: nowMs + checked.days * DAY_MS,
        firstSeenMs: nowMs,
        host: checked.host,
        sessionId: '',
        source: 'manual',
        state: 'active',
        validatedMs: nowMs,
      };
      upsertScanEntryRow(db, row);
      return { existed, row };
    },
    { audit: `scan-entries add ${checked.host}` },
  );
  await publishBlocklist(ctx);
  return result;
};

export const scanEntryRemove = async (
  ctx: ServerContext,
  input: string,
): Promise<string> => {
  const host = canonicalScanHost(input);
  await writeStore(
    ctx,
    (db) => {
      if (closeScanEntryRow(db, host) === 0) {
        throw new NxdError('not-found', `no scan entry: ${host}`);
      }
    },
    { audit: `scan-entries remove ${host}` },
  );
  await publishBlocklist(ctx);
  return host;
};

// The every-minute pass: flip active rows past expiry to 'expired' and
// republish blocklist.cdb only when something actually flipped. The
// generator's own expires_ms filter already excludes them, so a failed
// publish self-heals at the next lists-update.
export const sweepScanEntries = async (
  ctx: ServerContext,
): Promise<{ expired: number }> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const pending =
    readStore(ctx.dataDb, (db) => countExpiredScanEntries(db, nowMs)) ?? 0;
  if (pending === 0) {
    return { expired: 0 };
  }
  const expired = await writeStore(
    ctx,
    (db) => expireScanEntryRows(db, nowMs),
    { audit: 'scan-entries expire' },
  );
  await publishBlocklist(ctx);
  return { expired };
};

export interface ScanEntryPublishInput {
  brandKey: string;
  firstSeenMs: number;
  host: string;
  sessionId: string;
}

export interface ScanEntryPublishResult {
  published: boolean;
  row: ScanEntryRow;
}

// The scan pipeline's auto-publish (roadmap 6d-2): a candidate verdict
// writes the same row shape as a manual add with source 'scan' and the
// default expiry. A 'closed' row is never resurrected and an active
// 'manual' row is never overwritten — both are the owner's explicit
// choices over automation.
const publishSkipped = (row: ScanEntryRow | undefined): boolean =>
  row !== undefined &&
  (row.state === 'closed' ||
    (row.state === 'active' && row.source === 'manual'));

export const scanEntryPublish = async (
  ctx: ServerContext,
  input: ScanEntryPublishInput,
): Promise<ScanEntryPublishResult> => {
  const checked = scanEntryChecked(
    ctx,
    input.host,
    input.brandKey,
    SCAN_ENTRY_DEFAULT_DAYS,
  );
  const prior =
    readStore(ctx.dataDb, (db) =>
      listScanEntryRows(db).find((row) => row.host === checked.host),
    ) ?? null;
  if (publishSkipped(prior ?? undefined)) {
    return { published: false, row: prior as ScanEntryRow };
  }
  const nowMs = ctx.nowMs ?? Date.now();
  const result = await writeStore(
    ctx,
    (db) => {
      const existing = listScanEntryRows(db).find(
        (row) => row.host === checked.host,
      );
      if (publishSkipped(existing)) {
        return { published: false, row: existing as ScanEntryRow };
      }
      const row: ScanEntryRow = {
        brandKey: checked.brandKey,
        expiresMs: nowMs + SCAN_ENTRY_DEFAULT_DAYS * DAY_MS,
        firstSeenMs: input.firstSeenMs,
        host: checked.host,
        sessionId: input.sessionId,
        source: 'scan',
        state: 'active',
        validatedMs: nowMs,
      };
      upsertScanEntryRow(db, row);
      return { published: true, row };
    },
    { audit: `scan-entries publish ${checked.host}` },
  );
  if (result.published) {
    await publishBlocklist(ctx);
  }
  return result;
};

// Revalidation reject (roadmap 6d-2): a rescan that cleared the host
// closes the entry early instead of waiting for expiry. Only an
// active 'scan' row flips — 'manual' rows are the owner's own expiry
// management, an already-'expired' row keeps its mark, and a
// missing/'closed' row is a no-op like sweepScanEntries' zero case.
export const scanEntryRevalidationClose = async (
  ctx: ServerContext,
  input: string,
): Promise<void> => {
  const host = canonicalScanHost(input);
  const wasActive =
    readStore(
      ctx.dataDb,
      (db) =>
        db
          .prepare(
            'SELECT 1 AS x FROM scan_entries WHERE host = ? ' +
              "AND state = 'active' AND source = 'scan'",
          )
          .get(host) !== undefined,
    ) ?? false;
  if (!wasActive) {
    return;
  }
  await writeStore(
    ctx,
    (db) => {
      db.prepare(
        "UPDATE scan_entries SET state = 'closed' WHERE host = ? " +
          "AND state = 'active' AND source = 'scan'",
      ).run(host);
    },
    { audit: `scan-entries close ${host}` },
  );
  await publishBlocklist(ctx);
};
