// core/users/users-cdb.ts — build users.cdb entries from the store:
// one v1 user record per profile, keyed by the SNI name — the
// credential for both DoH and DoT — and by the `u/<acct>/<user>/<profile>`
// alias dnsdist.conf's BINDS table uses for plain-DNS subnet binds,
// so any endpoint resolves to it. The record carries what dnsdist's
// lookups need: the profile's blocklist category set
// (PROFILE_CATEGORY_SETS), the per-user and per-account qps limits,
// the debug expiry, the stats and threat-log flags and the own-domain
// rules.
//
// Own-domain rules merge like this: user and account rows hit every
// profile of that user or account, except that their allows only
// reach the default and ads profiles (kids and threat never inherit a
// parent's allow); profile rows hit their own profile. An allow beats
// a deny on the same name+kind. The optional globalAllow list
// (nxd-whitelist, core/lists/whitelist.ts) seeds every record's merge
// — it reaches kids and threat too.
import type { DatabaseSync } from 'node:sqlite';

import type { OwnDomainRule, UserRecord } from '../cdb/records.ts';
import type { CdbEntry } from '../cdb/write.ts';
import type { OwnDomainRow, ProfileRow } from '../store/db.ts';

import { buildCategoryMask, encodeUserRecord } from '../cdb/records.ts';
import { profileCategories } from '../lists/sources.ts';
import { userKey } from '../pure/format.ts';
import {
  formatLimitRowKey,
  listDebugRows,
  listLimitRows,
  listOwnDomainRows,
  listProfileRows,
} from '../store/entities.ts';

// Allows inherited from the user or account level only reach these
// profiles.
const INHERIT_ALLOW_PROFILES = new Set(['ads', 'default']);

const ruleApplies = (p: ProfileRow, r: OwnDomainRow): boolean => {
  switch (r.level) {
    case 'account':
      if (r.acct !== p.acct) {
        return false;
      }
      break;
    case 'user':
      if (r.acct !== p.acct || r.user !== p.user) {
        return false;
      }
      break;
    case 'profile':
      return r.acct === p.acct && r.user === p.user && r.profile === p.profile;
    default:
      // A level the code does not know (a stale row) never applies.
      return false;
  }

  // At the account and user level, denies hit every profile of the
  // target while allows hit only default and ads.
  return r.action === 'deny' || INHERIT_ALLOW_PROFILES.has(p.profile);
};

const ownRules = (
  p: ProfileRow,
  rows: OwnDomainRow[],
  globalAllow: readonly OwnDomainRule[],
): OwnDomainRule[] => {
  const merged = new Map<string, OwnDomainRule>();

  // The global allows (nxd-whitelist) seed the merge first: they
  // reach every profile, and an allow already in the map is never
  // overwritten below.
  for (const r of globalAllow) {
    merged.set(`${r.below ? 'regex' : 'exact'}:${r.name}`, r);
  }

  for (const r of rows) {
    if (!ruleApplies(p, r)) {
      continue;
    }

    const key = `${r.kind}:${r.name}`;
    const existing = merged.get(key);
    if (existing?.action === 'allow') {
      continue; // an allow already won this name+kind
    }

    merged.set(key, {
      action: r.action,
      below: r.kind === 'regex',
      name: r.name,
    });
  }

  return [...merged.values()];
};

const qps = (v: string | undefined): number => {
  const n = v === undefined ? 0 : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export const usersCdbEntries = (
  db: DatabaseSync,
  globalAllow: readonly OwnDomainRule[] = [],
): { entries: CdbEntry[]; keys: number } => {
  const limits = new Map(
    listLimitRows(db).map((r) => [formatLimitRowKey(r), r.value]),
  );

  const debug = new Map<string, number>();
  for (const r of listDebugRows(db)) {
    // Rows come in seq order, so the last row for a user wins.
    debug.set(userKey(r.acct, r.user), Number(r.epoch) || 0);
  }

  const own = listOwnDomainRows(db);
  const entries: CdbEntry[] = [];
  const seen = new Set<string>(); // hex keys — a collision between a sni and a u-alias keeps the first
  const push = (key: Buffer, value: Buffer): void => {
    const hex = key.toString('hex');
    if (seen.has(hex)) {
      return;
    }
    seen.add(hex);
    entries.push({ key, value });
  };

  for (const p of listProfileRows(db)) {
    const rec: UserRecord = {
      accountLimit: qps(limits.get(`@${p.acct}`)),
      acct: p.acct,
      categories: buildCategoryMask(profileCategories(p.profile)),
      debugUntil: debug.get(userKey(p.acct, p.user)) ?? 0,
      ownRules: ownRules(p, own, globalAllow),
      profile: p.profile,
      statsOff: p.statsOff,
      threatlogOff: p.threatlogOff,
      user: p.user,
      userLimit: qps(limits.get(userKey(p.acct, p.user))),
    };

    const value = encodeUserRecord(rec);
    push(Buffer.from(p.sni.toLowerCase(), 'utf8'), value);
    push(Buffer.from(`u/${p.acct}/${p.user}/${p.profile}`, 'utf8'), value);
  }

  return { entries, keys: entries.length };
};
