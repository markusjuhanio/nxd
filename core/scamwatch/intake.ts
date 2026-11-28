// core/scamwatch/intake.ts — scan intake: the free local prechecks
// that answer without a paid Devin scan (canonicalScanHost lives in
// core/lists/host.ts — shared with the block entries). Only a clear
// answer returns early; every resolver failure or parse miss is
// inconclusive ('none').
import type { ServerContext } from '../runtime/context.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { blocklistMask } from '../cdb/decide.ts';
import { digOut } from '../checks/probes.ts';
import { whitelistHit, whitelistRules } from '../lists/whitelist.ts';
import { officialScanHost } from './verdicts.ts';

export type ScanPrecheck =
  'blocked' | 'none' | 'nonexistent' | 'official' | 'whitelisted';

const TWO_PART_SUFFIXES = new Set([
  'ac.uk',
  'co.jp',
  'co.nz',
  'co.uk',
  'com.au',
  'com.br',
  'com.mx',
  'gov.uk',
  'net.au',
  'org.au',
  'org.uk',
]);

// Pilot approximation of a registrable domain: the last two labels, or the
// last three for a small explicit list of common two-part public suffixes.
export const scanBudgetHost = (host: string): string => {
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const count = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-count).join('.');
};

// Cheap local answers in the plan's fixed order — a whitelist allow beats
// every deny and scan. Only a clear NXDOMAIN is conclusive; every resolver
// failure or parse miss is inconclusive.
export const scanPrecheck = async (
  ctx: ServerContext,
  host: string,
): Promise<ScanPrecheck> => {
  if (whitelistHit(whitelistRules(ctx), host)) {
    return 'whitelisted';
  }
  try {
    const cdb = currentCdb(ctx, 'blocklist.cdb');
    if (blocklistMask(cdb, host) !== 0) {
      return 'blocked';
    }
  } catch {
    // A missing or unreadable bundle disables only this cost-saving precheck.
  }
  if (officialScanHost(host)) {
    return 'official';
  }
  const out = await digOut(ctx, ['+time=3', '+tries=1', '@127.0.0.1', host]);
  if (/status: NXDOMAIN\b/.test(out)) {
    return 'nonexistent';
  }
  return 'none';
};
