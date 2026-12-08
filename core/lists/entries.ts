// core/lists/entries.ts — the scan_entries rows: expiring threat blocks that
// the blocklist generator emits, plus the scan pipeline's writers.
// publishScanEntry auto-publishes a candidate verdict with source 'scan', and
// closeScanEntryAfterRevalidation closes the entry early when a rescan rejects
// it. addScanEntry and removeScanEntry use writeStore plus publishBlocklistCdb,
// like the tail of lists-update; expireScanEntries is the scan-worker cron's
// expiry pass and republishes only when an active row just went past expiry.
// The official-brand guard reads the scam brand table. That is the only
// lists → scamwatch edge, kept because "never block a real company's domain"
// is a service-wide rule, not a scan detail.
import type { ServerContext } from '../runtime/context.ts';

import { NxdError } from '../runtime/errors.ts';
import { officialScanHost, SCAM_BRANDS } from '../scamwatch/verdicts.ts';
import {
  closeScanEntryRow,
  countScanEntriesPastExpiry,
  insertOrUpdateScanEntryRow,
  listScanEntryRows,
  markScanEntryRowsExpired,
} from '../store/catalog.ts';
import { openStore, readStore, type ScanEntryRow } from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { canonicalizeScanHost } from './host.ts';
import { isWhitelistedHost, readWhitelistRules } from './whitelist.ts';

const DAY_MILLISECONDS = 24 * 3600 * 1000;
export const SCAN_ENTRY_DEFAULT_DAYS = 7;
export const SCAN_ENTRY_MAX_DAYS = 365;

export interface ScanEntryAddResult {
  existed: boolean;
  row: ScanEntryRow;
}

export const listScanEntries = (context: ServerContext): ScanEntryRow[] => {
  return readStore(context.dataDb, listScanEntryRows) ?? [];
};

const publishBlocklist = async (context: ServerContext): Promise<void> => {
  const db = openStore(context.dataDb);
  try {
    await publishBlocklistCdb(context, db);
  } finally {
    db.close();
  }
};

// The guards every writer shares: canonicalize the host, refuse official brand
// domains and whitelisted names, require a known brand key, and check the day
// count.
const canonicalizeAndValidateScanEntryInput = (
  context: ServerContext,
  hostInput: string,
  brandKey: string,
  days: number,
): { brandKey: string; days: number; host: string } => {
  const host = canonicalizeScanHost(hostInput);
  if (officialScanHost(host)) {
    throw new NxdError('invalid', 'official brand domain');
  }
  if (isWhitelistedHost(readWhitelistRules(context), host)) {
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

// Manual add, the command's path. It refuses the two names a block must never
// hit: a seed brand's official domain and a whitelisted name.
export const addScanEntry = async (
  context: ServerContext,
  hostInput: string,
  brandKey: string,
  days: number,
): Promise<ScanEntryAddResult> => {
  const validatedInput = canonicalizeAndValidateScanEntryInput(
    context,
    hostInput,
    brandKey,
    days,
  );
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();

  const result = await writeStore(
    context,
    (db) => {
      const existed =
        db
          .prepare('SELECT 1 AS x FROM scan_entries WHERE host = ?')
          .get(validatedInput.host) !== undefined;

      const row: ScanEntryRow = {
        brandKey: validatedInput.brandKey,
        expiresMs: nowMilliseconds + validatedInput.days * DAY_MILLISECONDS,
        firstSeenMs: nowMilliseconds,
        host: validatedInput.host,
        sessionId: '',
        source: 'manual',
        state: 'active',
        validatedMs: nowMilliseconds,
      };

      insertOrUpdateScanEntryRow(db, row);
      return { existed, row };
    },
    { audit: `scan-entries add ${validatedInput.host}` },
  );

  await publishBlocklist(context);
  return result;
};

export const removeScanEntry = async (
  context: ServerContext,
  hostInput: string,
): Promise<string> => {
  const host = canonicalizeScanHost(hostInput);
  await writeStore(
    context,
    (db) => {
      if (closeScanEntryRow(db, host) === 0) {
        throw new NxdError('not-found', `no scan entry: ${host}`);
      }
    },
    { audit: `scan-entries remove ${host}` },
  );

  await publishBlocklist(context);
  return host;
};

// The every-minute pass: flip active rows past expiry to 'expired' and
// republish blocklist.cdb only when something actually flipped. The
// generator's own expires_ms filter already excludes expired rows, so a
// failed publish self-heals at the next lists-update.
export const expireScanEntries = async (
  context: ServerContext,
): Promise<{ expired: number }> => {
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const pendingExpiryCount =
    readStore(context.dataDb, (db) =>
      countScanEntriesPastExpiry(db, nowMilliseconds),
    ) ?? 0;
  if (pendingExpiryCount === 0) {
    return { expired: 0 };
  }

  const expiredCount = await writeStore(
    context,
    (db) => markScanEntryRowsExpired(db, nowMilliseconds),
    { audit: 'scan-entries expire' },
  );

  await publishBlocklist(context);
  return { expired: expiredCount };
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

// A closed row is never resurrected, and an active manual row is never
// overwritten; both are the owner's explicit choices over automation.
const shouldSkipScanEntryPublish = (row: ScanEntryRow | undefined): boolean =>
  row !== undefined &&
  (row.state === 'closed' ||
    (row.state === 'active' && row.source === 'manual'));

// The scan pipeline's auto-publish: a candidate verdict writes the same row
// shape as a manual add with source 'scan' and the default expiry.
export const publishScanEntry = async (
  context: ServerContext,
  publishInput: ScanEntryPublishInput,
): Promise<ScanEntryPublishResult> => {
  const validatedInput = canonicalizeAndValidateScanEntryInput(
    context,
    publishInput.host,
    publishInput.brandKey,
    SCAN_ENTRY_DEFAULT_DAYS,
  );
  const priorRow =
    readStore(context.dataDb, (db) =>
      listScanEntryRows(db).find((row) => row.host === validatedInput.host),
    ) ?? null;
  if (shouldSkipScanEntryPublish(priorRow ?? undefined)) {
    return { published: false, row: priorRow as ScanEntryRow };
  }

  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const result = await writeStore(
    context,
    (db) => {
      const existingRow = listScanEntryRows(db).find(
        (row) => row.host === validatedInput.host,
      );
      if (shouldSkipScanEntryPublish(existingRow)) {
        return { published: false, row: existingRow as ScanEntryRow };
      }

      const row: ScanEntryRow = {
        brandKey: validatedInput.brandKey,
        expiresMs: nowMilliseconds + SCAN_ENTRY_DEFAULT_DAYS * DAY_MILLISECONDS,
        firstSeenMs: publishInput.firstSeenMs,
        host: validatedInput.host,
        sessionId: publishInput.sessionId,
        source: 'scan',
        state: 'active',
        validatedMs: nowMilliseconds,
      };

      insertOrUpdateScanEntryRow(db, row);
      return { published: true, row };
    },
    { audit: `scan-entries publish ${validatedInput.host}` },
  );

  if (result.published) {
    await publishBlocklist(context);
  }
  return result;
};

// Revalidation reject: a rescan that cleared the host closes the entry early
// instead of waiting for expiry. Only an active 'scan' row flips — 'manual'
// rows are the owner's own expiry management, an already-'expired' row keeps
// its mark, and a missing or 'closed' row is a no-op like expireScanEntries'
// zero case.
export const closeScanEntryAfterRevalidation = async (
  context: ServerContext,
  hostInput: string,
): Promise<void> => {
  const host = canonicalizeScanHost(hostInput);
  const wasActiveScanEntry =
    readStore(
      context.dataDb,
      (db) =>
        db
          .prepare(
            'SELECT 1 AS x FROM scan_entries WHERE host = ? ' +
              "AND state = 'active' AND source = 'scan'",
          )
          .get(host) !== undefined,
    ) ?? false;
  if (!wasActiveScanEntry) {
    return;
  }

  await writeStore(
    context,
    (db) => {
      db.prepare(
        "UPDATE scan_entries SET state = 'closed' WHERE host = ? " +
          "AND state = 'active' AND source = 'scan'",
      ).run(host);
    },
    { audit: `scan-entries close ${host}` },
  );

  await publishBlocklist(context);
};
