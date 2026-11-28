// core/lists/entries.ts — block_entries rows: expiring threat blocks
// the blocklistEntries generator emits (roadmap 6d-1, decision
// docs/plans/decisions/2026-11-27-zero-day-scam-detection.md; renamed
// from scam_entries/scam-entries to the generic block_entries/
// block-entries 2026-11-28 so other temporary blocks can reuse it).
// add/remove are writeStore + publishBlocklistCdb like lists-update's
// tail; sweepBlockEntries is the scan-worker cron's expiry pass — it
// only writes and republishes when an active row just went past expiry.
// The official-brand guard reads the scam brand table — the only
// lists → scamwatch edge, kept because "never block a real company's
// domain" is a service-wide rule, not a scan detail.
import type { ServerContext } from '../runtime/context.ts';

import { NxdError } from '../runtime/errors.ts';
import { officialScanHost, SCAM_BRANDS } from '../scamwatch/verdicts.ts';
import {
  type BlockEntryRow,
  closeBlockEntryRow,
  countExpiredBlockEntries,
  expireBlockEntryRows,
  listBlockEntryRows,
  openStore,
  readStore,
  upsertBlockEntryRow,
} from '../store/db.ts';
import { publishBlocklistCdb, writeStore } from '../store/publish.ts';
import { canonicalScanHost } from './host.ts';
import { whitelistHit, whitelistRules } from './whitelist.ts';

const DAY_MS = 24 * 3600 * 1000;
export const BLOCK_ENTRY_DEFAULT_DAYS = 7;
export const BLOCK_ENTRY_MAX_DAYS = 365;

export interface BlockEntryAddResult {
  existed: boolean;
  row: BlockEntryRow;
}

export const blockEntryList = (ctx: ServerContext): BlockEntryRow[] => {
  return readStore(ctx.dataDb, listBlockEntryRows) ?? [];
};

const publishBlocklist = async (ctx: ServerContext): Promise<void> => {
  const db = openStore(ctx.dataDb);
  try {
    await publishBlocklistCdb(ctx, db);
  } finally {
    db.close();
  }
};

// Manual add (the command's path; the scan pipeline's auto-publish
// writes the same row shape with source 'scan'). Refuses the two names
// a block must never hit: a seed brand's official domain and a
// whitelisted name.
export const blockEntryAdd = async (
  ctx: ServerContext,
  input: string,
  brandKey: string,
  days: number,
): Promise<BlockEntryAddResult> => {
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
  if (!Number.isInteger(days) || days < 1 || days > BLOCK_ENTRY_MAX_DAYS) {
    throw new NxdError(
      'invalid',
      `days must be a whole number 1-${BLOCK_ENTRY_MAX_DAYS}`,
    );
  }
  const nowMs = ctx.nowMs ?? Date.now();
  const result = await writeStore(
    ctx,
    (db) => {
      const existed =
        db
          .prepare('SELECT 1 AS x FROM block_entries WHERE host = ?')
          .get(host) !== undefined;
      const row: BlockEntryRow = {
        brandKey,
        expiresMs: nowMs + days * DAY_MS,
        firstSeenMs: nowMs,
        host,
        sessionId: '',
        source: 'manual',
        state: 'active',
        validatedMs: nowMs,
      };
      upsertBlockEntryRow(db, row);
      return { existed, row };
    },
    { audit: `block-entries add ${host}` },
  );
  await publishBlocklist(ctx);
  return result;
};

export const blockEntryRemove = async (
  ctx: ServerContext,
  input: string,
): Promise<string> => {
  const host = canonicalScanHost(input);
  await writeStore(
    ctx,
    (db) => {
      if (closeBlockEntryRow(db, host) === 0) {
        throw new NxdError('not-found', `no block entry: ${host}`);
      }
    },
    { audit: `block-entries remove ${host}` },
  );
  await publishBlocklist(ctx);
  return host;
};

// The every-minute pass: flip active rows past expiry to 'expired' and
// republish blocklist.cdb only when something actually flipped. The
// generator's own expires_ms filter already excludes them, so a failed
// publish self-heals at the next lists-update.
export const sweepBlockEntries = async (
  ctx: ServerContext,
): Promise<{ expired: number }> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const pending =
    readStore(ctx.dataDb, (db) => countExpiredBlockEntries(db, nowMs)) ?? 0;
  if (pending === 0) {
    return { expired: 0 };
  }
  const expired = await writeStore(
    ctx,
    (db) => expireBlockEntryRows(db, nowMs),
    { audit: 'block-entries expire' },
  );
  await publishBlocklist(ctx);
  return { expired };
};
