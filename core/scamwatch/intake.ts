// core/scamwatch/intake.ts — scan intake: canonical host reduction and
// the free local prechecks that answer without a paid Devin scan. Only a
// clear answer returns early; every resolver failure or parse miss is
// inconclusive ('none').
import { isIP } from 'node:net';

import type { ServerContext } from '../runtime/context.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { blocklistMask } from '../cdb/decide.ts';
import { digOut } from '../checks/probes.ts';
import { whitelistRules } from '../lists/whitelist.ts';
import { validDomain } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { sameOrBelow, SCAM_BRANDS } from './verdicts.ts';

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

// Canonical intake happens before every other step. A URL contributes only
// its hostname; bare input must already be a plain host. The fixed error
// text deliberately does not echo the submitted string.
export const canonicalScanHost = (input: string): string => {
  const trimmed = input.trim();
  let host: string;
  if (trimmed === '') {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname;
    } catch {
      throw new NxdError('invalid', 'invalid domain or url');
    }
  } else {
    host = trimmed;
  }
  host = host.toLowerCase().replace(/\.$/, '');
  const ipText =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIP(ipText) !== 0 || !validDomain(host)) {
    throw new NxdError('invalid', 'invalid domain or url');
  }
  return host;
};

// Pilot approximation of a registrable domain: the last two labels, or the
// last three for a small explicit list of common two-part public suffixes.
export const scanBudgetHost = (host: string): string => {
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const count = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-count).join('.');
};

// True when the host is one of the seed brands' official domains (or a
// subdomain of one). Shared by scanPrecheck and background discovery.
export const officialScanHost = (host: string): boolean =>
  SCAM_BRANDS.some((brand) =>
    brand.officialDomains.some((official) => sameOrBelow(host, official)),
  );

// Cheap local answers in the plan's fixed order — a whitelist allow beats
// every deny and scan. Only a clear NXDOMAIN is conclusive; every resolver
// failure or parse miss is inconclusive.
export const scanPrecheck = async (
  ctx: ServerContext,
  host: string,
): Promise<ScanPrecheck> => {
  if (
    whitelistRules(ctx).some((rule) =>
      rule.below ? sameOrBelow(host, rule.name) : host === rule.name,
    )
  ) {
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
