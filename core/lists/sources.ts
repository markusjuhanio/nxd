// core/lists/sources.ts — the blocklist catalog: the URL → category map that
// lists-update syncs the lists table from at the start of every run, and
// buildListFileName, the URL → downloaded-file name rule that lists-update
// writes and the CDB generator reads back. A new blocklist goes into this
// catalog and the next `lists-update` run picks it up; removing a line deletes
// the row and its downloaded file on the next run. The file:// paths must
// stay the core/lists/custom/ deploy targets (manifest row
// core/lists/custom/).
import { createHash } from 'node:crypto';

import type { ListCategory } from '../store/tables/lists.ts';

export const LIST_CATEGORIES: readonly ListCategory[] = [
  'ads',
  'adult',
  'bypass',
  'dyndns',
  'gambling',
  'nosafesearch',
  'piracy',
  'threat',
];

// url → category: the oisd, popupads and pro lists plus nxd-ads are
// ads; tif, fake, the DNSBunker CTI list and nxd-threat are threat;
// dyndns is dyndns; nsfw and nxd-kids are adult; gambling is
// gambling; nosafesearch is nosafesearch; doh-vpn-proxy-bypass is
// bypass; anti.piracy is piracy.
export const LIST_SOURCES: ReadonlyMap<string, ListCategory> = new Map<
  string,
  ListCategory
>([
  ['https://big.oisd.nl', 'ads'],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/anti.piracy.txt',
    'piracy',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/doh-vpn-proxy-bypass.txt',
    'bypass',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/dyndns.txt',
    'dyndns',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/fake.txt',
    'threat',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/gambling.txt',
    'gambling',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/nosafesearch.txt',
    'nosafesearch',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/nsfw.txt',
    'adult',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt',
    'ads',
  ],
  [
    'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.txt',
    'threat',
  ],
  [
    'https://raw.githubusercontent.com/DNSBunker/CTI/main/adblock.txt',
    'threat',
  ],
  [
    'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/popupads.txt',
    'ads',
  ],
  ['file:///opt/nxd/dns/lists/nxd-ads.txt', 'ads'],
  ['file:///opt/nxd/dns/lists/nxd-kids.txt', 'adult'],
  ['file:///opt/nxd/dns/lists/nxd-threat.txt', 'threat'],
]);

// The downloaded file's name inside the lists directory: the first 16 hex characters
// of sha256(url) plus .txt. The name is stable, derived from the URL, and has
// no path characters. lists-update writes it and the blocklist generator reads
// it back; the rule changes in this one place.
export const buildListFileName = (url: string): string => {
  return `${createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 16)}.txt`;
};

// profile → the blocklist categories it filters by: default
// gets ads+threat, ads gets ads only, threat gets threat+dyndns,
// kids gets every category; 'none' is a reserved name (the
// unfiltered profile was removed) and unknown profile names still
// filter nothing. Changing a profile's mix is a repo change + a
// users.cdb rebuild.
const EMPTY_CATEGORY_SET: ReadonlySet<ListCategory> = new Set();

export const PROFILE_CATEGORY_SETS: ReadonlyMap<
  string,
  ReadonlySet<ListCategory>
> = new Map([
  ['default', new Set<ListCategory>(['ads', 'threat'])],
  ['ads', new Set<ListCategory>(['ads'])],
  ['threat', new Set<ListCategory>(['dyndns', 'threat'])],
  ['kids', new Set<ListCategory>(LIST_CATEGORIES)],
]);

export const getProfileCategories = (
  profile: string,
): ReadonlySet<ListCategory> =>
  PROFILE_CATEGORY_SETS.get(profile) ?? EMPTY_CATEGORY_SET;
