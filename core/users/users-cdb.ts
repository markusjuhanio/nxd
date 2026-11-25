// core/users/users-cdb.ts — build users.cdb entries from the store
// (roadmap 2b A4): one v1 user record per profile, keyed by the SNI
// name — the credential for both DoH and DoT since roadmap 4f — and
// the `u/<user>/<profile>` alias dnsdist.conf's BINDS table uses for
// plain-DNS subnet binds (stage C1) so any endpoint resolves to it.
// The record carries what dnsdist's stage-C lookups need — the
// profile's blocklist category set (PROFILE_CATEGORY_SETS, the code
// copy of the Pi-hole feed matrix), per-user/account qps limits, the
// debug expiry, the stats/threat-log flags and own-domain rules.
// Own-domain rules merge like the Pi-hole group linking:
// user/account rows hit every profile of that user/account except
// that their ALLOWS only reach the default and ads profiles
// (kids/security never inherit a parent's allow); profile rows hit
// their own profile. Allow beats deny on the same name+kind, like
// Pi-hole's whitelist group winning over the deny group. The
// optional globalAllow list (nxd-whitelist, core/lists/whitelist.ts)
// seeds every record's merge — it reaches kids and security too.
import type { DatabaseSync } from 'node:sqlite';

import type { OwnRule, UserRecord } from '../cdb/records.ts';
import type { CdbEntry } from '../cdb/write.ts';
import type { OwnDomainRow, ProfileRow } from '../store/db.ts';

import { categoryMask, encodeUserRecord } from '../cdb/records.ts';
import { profileCategories } from '../lists/sources.ts';
import {
  listDebugRows,
  listLimitRows,
  listOwnDomainRows,
  listProfileRows,
} from '../store/db.ts';

// allow-bearing levels only reach these profiles (Pi-hole ua_/aa_
// groups link only to the default+ads clients)
const INHERIT_ALLOW_PROFILES = new Set(['ads', 'default']);

const ruleApplies = (p: ProfileRow, r: OwnDomainRow): boolean => {
  switch (r.level) {
    case 'account':
      if (r.target !== p.acct) {
        return false;
      }
      break;
    case 'user':
      if (r.target !== p.user) {
        return false;
      }
      break;
    case 'profile':
      return r.target === `${p.user}/${p.profile}`;
    default:
      // a level the code no longer knows (a stale row, e.g. the
      // removed 'service' level) never applies
      return false;
  }
  // account/user level: denies hit every profile of the target, allows
  // only default/ads
  return r.action === 'deny' || INHERIT_ALLOW_PROFILES.has(p.profile);
};

const ownRules = (
  p: ProfileRow,
  rows: OwnDomainRow[],
  globalAllow: readonly OwnRule[],
): OwnRule[] => {
  const merged = new Map<string, OwnRule>();
  // global allows (nxd-whitelist) seed first: they reach every
  // profile and an existing allow is never overwritten below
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
      continue; // allow already won this name+kind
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
  globalAllow: readonly OwnRule[] = [],
): { entries: CdbEntry[]; keys: number } => {
  const limits = new Map(listLimitRows(db).map((r) => [r.key, r.value]));
  const debug = new Map<string, number>();
  for (const r of listDebugRows(db)) {
    // rows come in seq order — last-in-seq-wins like the Lua table
    debug.set(r.user, Number(r.epoch) || 0);
  }
  const own = listOwnDomainRows(db);
  const entries: CdbEntry[] = [];
  const seen = new Set<string>(); // hex keys — a sni/u-alias collision keeps the first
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
      categories: categoryMask(profileCategories(p.profile)),
      debugUntil: debug.get(p.user) ?? 0,
      ownRules: ownRules(p, own, globalAllow),
      profile: p.profile,
      statsOff: p.statsOff,
      threatlogOff: p.threatlogOff,
      user: p.user,
      userLimit: qps(limits.get(p.user)),
    };
    const value = encodeUserRecord(rec);
    push(Buffer.from(p.sni.toLowerCase(), 'utf8'), value);
    push(Buffer.from(`u/${p.user}/${p.profile}`, 'utf8'), value);
  }
  return { entries, keys: entries.length };
};
