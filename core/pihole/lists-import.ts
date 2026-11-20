// core/pihole/lists-import.ts — gravity.db adlist → lists rows
// (roadmap 2b stage A task A3): every enabled adlist address whose
// url is in the LIST_SOURCES catalog becomes a lists row with its
// catalog category; the row's Pi-hole group names come along for the
// dry-run review. enabled=0 rows are counted 'disabled', an adlist
// url missing from the catalog 'not in catalog' (Pi-hole uses a list
// the fetcher would ignore) and a catalog url no adlist row carries
// 'not in adlist' (the fetcher would download a list nothing uses).
// Same hex-armored piholeQuery protocol as own-import.ts
// (SEP/unhex in db.ts).
import type { ServerContext } from '../runtime/context.ts';
import type { ListCategory } from '../store/db.ts';

import { LIST_SOURCES } from '../lists/sources.ts';
import { cmpStr } from '../pure/format.ts';
import { piholeQuery, SEP, unhex } from './db.ts';

// adlist → id, address, enabled as char(31)-joined fields inside
// hex() — same wire format as own-import's queries.
const LIST_SQL =
  'SELECT hex(id || char(31) || address || char(31) || enabled) ' +
  'FROM adlist ORDER BY id;';

// adlist_by_group → adlist_id|group_id|group name in the same
// hex-armored form; the LEFT JOIN keeps links whose group row is
// gone (id 0 'Default' has no "group" row on some Pi-hole versions) —
// a missing name resolves to 'Default' for id 0 and '#<id>'
// otherwise. The newline guard mirrors own-import's LINK_SQL.
const LINK_SQL =
  'SELECT hex(ag.adlist_id || char(31) || ag.group_id || char(31) || ' +
  "replace(COALESCE(g.name, ''), char(10), ' ')) " +
  'FROM adlist_by_group ag ' +
  'LEFT JOIN "group" g ON g.id = ag.group_id;';

export interface ListImportRow {
  category: ListCategory;
  groups: string[]; // the row's current Pi-hole group names, for the dry-run review
  url: string;
}

export interface ListImportResult {
  notInAdlist: string[]; // catalog urls no enabled adlist row carries
  notInCatalog: string[]; // enabled adlist urls missing from the catalog
  rows: ListImportRow[];
  skipped: {
    disabled: number; // enabled = 0
    invalid: number; // malformed wire row
  };
}

// readListsImport — the dry run's whole read: two strict gravity.db
// queries (a failure aborts like a failed own_db did under set -e).
// Writes nothing.
export const readListsImport = async (
  ctx: ServerContext,
): Promise<ListImportResult> => {
  const out: ListImportResult = {
    notInAdlist: [],
    notInCatalog: [],
    rows: [],
    skipped: { disabled: 0, invalid: 0 },
  };
  const [listText, linkText] = [
    await piholeQuery(ctx, LIST_SQL, { bail: true, strict: true }),
    await piholeQuery(ctx, LINK_SQL, { bail: true, strict: true }),
  ];
  // adlist_id → its group names (resolved: id 0 → 'Default', a
  // dangling id → '#<id>')
  const links = new Map<number, string[]>();
  for (const hex of linkText.split('\n')) {
    if (hex === '') {
      continue;
    }
    const f = unhex(hex).split(SEP);
    if (f.length < 3) {
      continue;
    }
    const alId = Number(f[0]);
    const gid = Number(f[1]);
    let name = f.slice(2).join(SEP);
    if (name === '') {
      name = gid === 0 ? 'Default' : `#${gid}`;
    }
    if (!Number.isInteger(alId)) {
      continue;
    }
    const arr = links.get(alId);
    if (arr === undefined) {
      links.set(alId, [name]);
    } else {
      arr.push(name);
    }
  }
  const seen = new Set<string>();
  for (const hex of listText.split('\n')) {
    if (hex === '') {
      continue;
    }
    const f = unhex(hex).split(SEP);
    if (f.length < 3) {
      out.skipped.invalid++;
      continue;
    }
    const id = Number(f[0]);
    const url = f[1];
    if (!Number.isInteger(id)) {
      out.skipped.invalid++;
      continue;
    }
    if (f[2] === '0') {
      out.skipped.disabled++;
      continue;
    }
    const category = LIST_SOURCES.get(url);
    if (category === undefined) {
      out.notInCatalog.push(url);
      continue;
    }
    if (seen.has(url)) {
      continue;
    }
    seen.add(url);
    out.rows.push({
      category,
      groups: [...new Set(links.get(id) ?? [])].sort(cmpStr),
      url,
    });
  }
  for (const url of LIST_SOURCES.keys()) {
    if (!seen.has(url)) {
      out.notInAdlist.push(url);
    }
  }
  out.rows.sort((a, b) => cmpStr(a.url, b.url));
  out.notInAdlist.sort(cmpStr);
  out.notInCatalog.sort(cmpStr);
  return out;
};
