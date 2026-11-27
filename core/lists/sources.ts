// core/lists/sources.ts — the blocklist catalog (roadmap 2b stage A
// task A3): the URL → category map lists-update syncs the lists table
// from at the start of every run (C2-1), and listFileName the url →
// downloaded-file name rule lists-update writes and A4's CDB
// generator reads back. A new blocklist goes into this catalog and the
// next `lists-update` run picks it up; removing a line deletes the
// row and its downloaded file on the next run (the file:// paths must
// stay the core/lists/custom/ deploy targets, manifest row
// core/lists/custom/).
import { createHash } from 'node:crypto';

import type { ListCategory } from '../store/db.ts';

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

// url → category. The owner's 15 adlist-dump urls
// (2026-11-20, all enabled=1; DNSBunker CTI restored
// 2026-11-25) plus nxd-scamwatch (added 2026-11-27):
// oisd/popupads/pro/nxd-ads → ads;
// tif/fake/DNSBunker CTI/nxd-threat/nxd-scamwatch → threat; dyndns → dyndns;
// nsfw/nxd-kids → adult; gambling → gambling; nosafesearch →
// nosafesearch; doh-vpn-proxy-bypass → bypass; anti.piracy → piracy.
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
  ['file:///opt/nxd/dns/lists/nxd-scamwatch.txt', 'threat'],
  ['file:///opt/nxd/dns/lists/nxd-threat.txt', 'threat'],
]);

// The downloaded file's name inside ctx.listsDir: sha256(url) hex
// truncated to 16 chars + .txt — stable, url-derived, no path
// characters. lists-update writes it, A4's generator reads it back;
// the rule changes in this one place.
export const listFileName = (url: string): string => {
  return `${createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 16)}.txt`;
};

// profile → the blocklist categories it filters by (roadmap 2b A4) —
// the same feed matrix the Pi-hole groups encode (KI-02): default
// gets ads+threat, ads gets ads only, threat gets threat+dyndns,
// kids gets every category; 'none' and unknown profiles filter
// nothing. The mapping lives in code now — changing a profile's mix
// is a repo change + a users.cdb rebuild, not a Pi-hole group edit.
const NO_CATEGORIES: ReadonlySet<ListCategory> = new Set();

export const PROFILE_CATEGORY_SETS: ReadonlyMap<
  string,
  ReadonlySet<ListCategory>
> = new Map([
  ['default', new Set<ListCategory>(['ads', 'threat'])],
  ['ads', new Set<ListCategory>(['ads'])],
  ['threat', new Set<ListCategory>(['dyndns', 'threat'])],
  ['kids', new Set<ListCategory>(LIST_CATEGORIES)],
]);

export const profileCategories = (profile: string): ReadonlySet<ListCategory> =>
  PROFILE_CATEGORY_SETS.get(profile) ?? NO_CATEGORIES;
