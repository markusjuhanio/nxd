// core/pihole/own-import.ts — gravity.db → own_domains rows
// (roadmap 2b stage A task A2): the classification `own-domains-import`
// applies. domainlist rows are shared (UNIQUE(domain,type)) so the
// import reads the group LINKS, not the comment: every link into an own
// group (p_/ua_/ud_/aa_/ad_, parseOwnGroup) emits one own row for that
// level/target; any link into a non-own group also emits ONE service
// row (admin rules flatten service-wide and keep their written comment
// as the reason); a row with no links applies to nothing in Pi-hole and
// is counted 'ungrouped'. Action and kind always come from
// domainlist.type — a group letter that disagrees is a 'mismatch' note,
// never a rewrite. enabled=0 rows, unparseable domains and regex rules
// in a shape the store can't represent are counted, not imported.
import type { ServerContext } from '../runtime/context.ts';
import type {
  OwnDomainAction,
  OwnDomainKind,
  OwnDomainRow,
} from '../store/db.ts';
import type { OwnGroupRef, OwnLevel } from './own-domains.ts';

import { cmpStr } from '../pure/format.ts';
import { validDomain } from '../pure/validate.ts';
import {
  listAccountRows,
  listProfileRows,
  listUserRows,
  readStore,
} from '../store/db.ts';
import { piholeQuery } from './db.ts';
import { parseOwnGroup } from './own-domains.ts';

// Wire format: each row is ONE expression — the fields joined by
// char(31), wrapped in hex(). char(31) cannot appear in a domain, group
// name or comment, so '|' inside a regex or comment can never shift
// the fields the way the default -list separator would. But the
// sqlite3 CLI prints control characters in caret notation (^_) — a
// bare char(31) separator would never reach the parser — so hex()
// carries each row as printable text and it is decoded back before
// splitting (hex output itself can never contain '\n', so one output
// line is one row; hex(NULL) would print empty but every column here
// is NOT NULL or COALESCE'd).
const SEP = '\x1f';

// one output line → the char(31)-joined row text; a malformed line
// decodes to truncated bytes and falls into a skip counter below
const unhex = (line: string): string => {
  return Buffer.from(line, 'hex').toString('utf8');
};

// domainlist → id, type, domain, enabled, comment as char(31)-joined
// fields inside hex(); comment is last (free text — the tail is joined
// back so a separator inside it could never shift the fields). comment
// is the one nullable column (admin/API rows): COALESCE keeps the row
// visible — x || NULL would produce NULL — and char(10)→space keeps the
// free text one-line for the store copy and the report.
const LIST_SQL =
  'SELECT hex(id || char(31) || type || char(31) || domain || char(31) || ' +
  "enabled || char(31) || replace(COALESCE(comment, ''), char(10), ' ')) " +
  'FROM domainlist ORDER BY id;';

// domainlist_by_group → domainlist_id|group_id|group name in the same
// hex-armored form; the LEFT JOIN keeps links whose group row is gone
// (group_id 0 'Default' has no "group" row on some Pi-hole versions) —
// a missing name resolves to 'Default' for id 0 and '#<id>' otherwise,
// both non-own. The same newline guard as LIST_SQL's comment keeps the
// name one-line.
const LINK_SQL =
  'SELECT hex(dg.domainlist_id || char(31) || dg.group_id || char(31) || ' +
  "replace(COALESCE(g.name, ''), char(10), ' ')) " +
  'FROM domainlist_by_group dg ' +
  'LEFT JOIN "group" g ON g.id = dg.group_id;';

export interface OwnImportServiceRow extends OwnDomainRow {
  groups: string[]; // the row's current Pi-hole group names, for the dry-run review
}

export interface OwnImportResult {
  notes: {
    foreignComment: number; // comment != 'own' on a row inside own groups — the reason is kept
    mismatch: number; // own-group letter (ua_/ad_/…) disagrees with the row's type
    ownComment: number; // comment 'own' but no own-group link — became a service row
    unknownTarget: number; // own-group target has no store row (deleted entity)
  };
  rows: OwnDomainRow[];
  service: OwnImportServiceRow[];
  skipped: {
    disabled: number; // enabled = 0
    invalid: number; // exact domain fails validDomain (or bad type/id)
    noncanonical: number; // regex not in the canonical (\.|^)name$ shape
    ungrouped: number; // no domainlist_by_group links at all
  };
}

interface StoredDomain {
  action: OwnDomainAction;
  kind: OwnDomainKind;
  name: string;
}

// domainlist.type → action/kind: 0 allow/exact, 1 deny/exact,
// 2 allow/regex, 3 deny/regex (the same mapping listOwnDomains' SQL
// uses). Anything outside 0-3 is 'invalid'.
const parseStoredDomain = (
  type: number,
  domain: string,
): StoredDomain | 'invalid' | 'noncanonical' => {
  if (!Number.isInteger(type) || type < 0 || type > 3) {
    return 'invalid';
  }
  const action = type % 2 === 0 ? 'allow' : 'deny';
  const kind = type < 2 ? 'exact' : 'regex';
  const d = domain.toLowerCase();
  if (kind === 'exact') {
    const name = d.endsWith('.') ? d.slice(0, -1) : d;
    return validDomain(name) ? { action, kind, name } : 'invalid';
  }
  // regex: only the canonical own_parse shape — prefix "(\.|^)", a $
  // suffix, and a middle that is EXACTLY a valid domain with every dot
  // escaped. Anything else (unescaped dots, other metachars, a missing
  // prefix) is reported, not imported: the store's regex kind means
  // "name and below" and cannot represent it.
  const m = /^\(\\\.\|\^\)(.+)\$$/.exec(d);
  if (m === null) {
    return 'noncanonical';
  }
  const middle = m[1];
  const name = middle.replace(/\\\./g, '.');
  if (!validDomain(name) || name.replace(/\./g, '\\.') !== middle) {
    return 'noncanonical';
  }
  return { action, kind, name };
};

const rowCmp = (a: OwnDomainRow, b: OwnDomainRow): number => {
  return (
    cmpStr(a.level, b.level) ||
    cmpStr(a.target, b.target) ||
    cmpStr(a.name, b.name) ||
    cmpStr(a.kind, b.kind) ||
    cmpStr(a.action, b.action)
  );
};

const serviceCmp = (a: OwnImportServiceRow, b: OwnImportServiceRow): number => {
  return (
    cmpStr(a.name, b.name) ||
    cmpStr(a.action, b.action) ||
    cmpStr(a.kind, b.kind)
  );
};

// readOwnImport — the dry run's whole read: two strict gravity.db
// queries (a failure aborts like a failed own_db did under set -e) plus
// one store read for the unknown-target notes. Writes nothing.
export const readOwnImport = async (
  ctx: ServerContext,
): Promise<OwnImportResult> => {
  const out: OwnImportResult = {
    notes: {
      foreignComment: 0,
      mismatch: 0,
      ownComment: 0,
      unknownTarget: 0,
    },
    rows: [],
    service: [],
    skipped: {
      disabled: 0,
      invalid: 0,
      noncanonical: 0,
      ungrouped: 0,
    },
  };
  const [listText, linkText] = [
    await piholeQuery(ctx, LIST_SQL, { bail: true, strict: true }),
    await piholeQuery(ctx, LINK_SQL, { bail: true, strict: true }),
  ];
  // domainlist_id → its group names (resolved: id 0 → 'Default', a
  // dangling id → '#<id>'); both resolve non-own
  const links = new Map<number, string[]>();
  for (const hex of linkText.split('\n')) {
    if (hex === '') {
      continue;
    }
    const f = unhex(hex).split(SEP);
    if (f.length < 3) {
      continue;
    }
    const dlId = Number(f[0]);
    const gid = Number(f[1]);
    let name = f.slice(2).join(SEP);
    if (name === '') {
      name = gid === 0 ? 'Default' : `#${gid}`;
    }
    if (!Number.isInteger(dlId)) {
      continue;
    }
    const arr = links.get(dlId);
    if (arr === undefined) {
      links.set(dlId, [name]);
    } else {
      arr.push(name);
    }
  }
  // known own targets for the unknown-target notes — a missing store
  // skips the check entirely (the dry run must not create it)
  const known = readStore(ctx.dataDb, (db) => ({
    accounts: new Set(listAccountRows(db).map((r) => r.id)),
    profiles: new Set(listProfileRows(db).map((p) => `${p.user}/${p.profile}`)),
    users: new Set(listUserRows(db).map((r) => r.user)),
  }));
  const targetKnown = (level: OwnLevel, target: string): boolean => {
    if (known === null) {
      return true;
    }
    switch (level) {
      case 'account':
        return known.accounts.has(target);
      case 'profile':
        return known.profiles.has(target);
      case 'user':
        return known.users.has(target);
    }
  };
  const seen = new Set<string>();
  const pushRow = (row: OwnDomainRow): boolean => {
    const key = `${row.level}${row.target}${row.name}${row.kind}${row.action}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    out.rows.push(row);
    return true;
  };
  for (const hex of listText.split('\n')) {
    if (hex === '') {
      continue;
    }
    const f = unhex(hex).split(SEP);
    if (f.length < 5) {
      out.skipped.invalid++;
      continue;
    }
    const id = Number(f[0]);
    const type = Number(f[1]);
    const domain = f[2];
    const enabled = f[3];
    const comment = f.slice(4).join(SEP);
    if (!Number.isInteger(id)) {
      out.skipped.invalid++;
      continue;
    }
    if (enabled === '0') {
      out.skipped.disabled++;
      continue;
    }
    const dom = parseStoredDomain(type, domain);
    if (dom === 'invalid') {
      out.skipped.invalid++;
      continue;
    }
    if (dom === 'noncanonical') {
      out.skipped.noncanonical++;
      continue;
    }
    const rowLinks = links.get(id) ?? [];
    if (rowLinks.length === 0) {
      out.skipped.ungrouped++;
      continue;
    }
    const ownRefs: OwnGroupRef[] = [];
    let nonOwn = 0;
    for (const g of rowLinks) {
      const ref = parseOwnGroup(g);
      if (ref === null) {
        nonOwn++;
      } else {
        ownRefs.push(ref);
      }
    }
    if (ownRefs.length > 0 && comment !== 'own') {
      out.notes.foreignComment++;
    }
    if (ownRefs.length === 0 && nonOwn > 0 && comment === 'own') {
      out.notes.ownComment++;
    }
    for (const ref of ownRefs) {
      if (ref.action !== null && ref.action !== dom.action) {
        out.notes.mismatch++;
      }
      if (!targetKnown(ref.level, ref.target)) {
        out.notes.unknownTarget++;
      }
      pushRow({
        action: dom.action,
        comment,
        kind: dom.kind,
        level: ref.level,
        name: dom.name,
        target: ref.target,
      });
    }
    if (nonOwn > 0) {
      const row: OwnDomainRow = {
        action: dom.action,
        comment,
        kind: dom.kind,
        level: 'service',
        name: dom.name,
        target: '',
      };
      if (pushRow(row)) {
        out.service.push({
          ...row,
          groups: [...new Set(rowLinks)].sort(cmpStr),
        });
      }
    }
  }
  out.rows.sort(rowCmp);
  out.service.sort(serviceCmp);
  return out;
};
