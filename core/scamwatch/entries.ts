// core/scamwatch/entries.ts — scam_entries rows: the validated scam
// blocks blocklistEntries emits as threat-category records (roadmap
// 6d-1, decision docs/plans/decisions/2026-11-27-zero-day-scam-detection.md).
// add/remove are writeStore + publishBlocklistCdb like lists-update's
// tail; sweepScamEntries is the scan-worker cron's expiry pass — it
// only writes and republishes when an active row just went past expiry.
import type { ServerContext } from '../runtime/context.ts';

import { whitelistHit, whitelistRules } from '../lists/whitelist.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  closeScamEntryRow,
  countExpiredScamEntries,
  expireScamEntryRows,
  listScamEntryRows,
  openStore,
  readStore,
  type ScamEntryRow,
  upsertScamEntryRow,
} from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { canonicalScanHost, officialScanHost } from './intake.ts';
import { SCAM_BRANDS } from './verdicts.ts';

const DAY_MS = 24 * 3600 * 1000;
export const SCAM_ENTRY_DEFAULT_DAYS = 7;
export const SCAM_ENTRY_MAX_DAYS = 365;

export interface ScamEntryAddResult {
  existed: boolean;
  row: ScamEntryRow;
}

export const scamEntryList = (ctx: ServerContext): ScamEntryRow[] => {
  return readStore(ctx.dataDb, listScamEntryRows) ?? [];
};

const publishBlocklist = async (ctx: ServerContext): Promise<void> => {
  const db = openStore(ctx.dataDb);
  try {
    await publishBlocklistCdb(ctx, db);
  } finally {
    db.close();
  }
};

// Manual add (the command's path; task 2's auto-publish writes the same
// row shape with source 'scan'). Refuses the two names a block must
// never hit: a seed brand's official domain and a whitelisted name.
export const scamEntryAdd = async (
  ctx: ServerContext,
  input: string,
  brandKey: string,
  days: number,
): Promise<ScamEntryAddResult> => {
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
  if (!Number.isInteger(days) || days < 1 || days > SCAM_ENTRY_MAX_DAYS) {
    throw new NxdError(
      'invalid',
      `days must be a whole number 1-${SCAM_ENTRY_MAX_DAYS}`,
    );
  }
  const nowMs = ctx.nowMs ?? Date.now();
  const result = await writeStore(
    ctx,
    (db) => {
      const existed =
        db
          .prepare('SELECT 1 AS x FROM scam_entries WHERE host = ?')
          .get(host) !== undefined;
      const row: ScamEntryRow = {
        brandKey,
        expiresMs: nowMs + days * DAY_MS,
        firstSeenMs: nowMs,
        host,
        sessionId: '',
        source: 'manual',
        state: 'active',
        validatedMs: nowMs,
      };
      upsertScamEntryRow(db, row);
      return { existed, row };
    },
    { audit: `scam-entries add ${host}` },
  );
  await publishBlocklist(ctx);
  return result;
};

export const scamEntryRemove = async (
  ctx: ServerContext,
  input: string,
): Promise<string> => {
  const host = canonicalScanHost(input);
  await writeStore(
    ctx,
    (db) => {
      if (closeScamEntryRow(db, host) === 0) {
        throw new NxdError('not-found', `no scam entry: ${host}`);
      }
    },
    { audit: `scam-entries remove ${host}` },
  );
  await publishBlocklist(ctx);
  return host;
};

// The every-minute pass: flip active rows past expiry to 'expired' and
// republish blocklist.cdb only when something actually flipped. The
// generator's own expires_ms filter already excludes them, so a failed
// publish self-heals at the next lists-update.
export const sweepScamEntries = async (
  ctx: ServerContext,
): Promise<{ expired: number }> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const pending =
    readStore(ctx.dataDb, (db) => countExpiredScamEntries(db, nowMs)) ?? 0;
  if (pending === 0) {
    return { expired: 0 };
  }
  const expired = await writeStore(
    ctx,
    (db) => expireScamEntryRows(db, nowMs),
    { audit: 'scam-entries expire' },
  );
  await publishBlocklist(ctx);
  return { expired };
};
