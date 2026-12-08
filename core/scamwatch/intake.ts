// core/scamwatch/intake.ts — scan intake: the free local prechecks
// that answer without a paid Devin scan (canonicalizeScanHost lives in
// core/lists/host.ts — shared with the scan entries). Only a clear
// answer returns early; every resolver failure or parse miss is
// inconclusive ('none').
import type { ServerContext } from '../runtime/context.ts';

import { openCurrentCdb } from '../cdb/bundle.ts';
import { lookupBlocklistMask } from '../cdb/decide.ts';
import { readDigOutput } from '../checks/probes.ts';
import { isWhitelistedHost, readWhitelistRules } from '../lists/whitelist.ts';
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

// Approximation of a registrable domain: the last two labels, or the
// last three for a small explicit list of common two-part public suffixes.
export const budgetHostOf = (host: string): string => {
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const count = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-count).join('.');
};

// Cheap local answers in a fixed order — a whitelist allow beats
// every deny and scan. Only a clear NXDOMAIN is conclusive; every resolver
// failure or parse miss is inconclusive.
export const scanPrecheck = async (
  context: ServerContext,
  host: string,
): Promise<ScanPrecheck> => {
  if (isWhitelistedHost(readWhitelistRules(context), host)) {
    return 'whitelisted';
  }

  try {
    const cdb = openCurrentCdb(context, 'blocklist.cdb');
    if (lookupBlocklistMask(cdb, host) !== 0) {
      return 'blocked';
    }
  } catch {
    // a missing or unreadable bundle only disables this cost-saving check
  }

  if (officialScanHost(host)) {
    return 'official';
  }

  const digOutput = await readDigOutput(context, [
    '+time=3',
    '+tries=1',
    '@127.0.0.1',
    host,
  ]);
  if (/status: NXDOMAIN\b/.test(digOutput)) {
    return 'nonexistent';
  }
  return 'none';
};
