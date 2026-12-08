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
import type { OwnDomainRow } from '../store/tables/own-domains.ts';
import type { ProfileRow } from '../store/tables/users.ts';

import { buildCategoryMask, encodeUserRecord } from '../cdb/records.ts';
import { getProfileCategories } from '../lists/sources.ts';
import { userKey } from '../pure/format.ts';
import { listDebugRows } from '../store/tables/debug.ts';
import { formatLimitRowKey, listLimitRows } from '../store/tables/limits.ts';
import { listOwnDomainRows } from '../store/tables/own-domains.ts';
import { listProfileRows } from '../store/tables/users.ts';

// Allows inherited from the user or account level only reach these
// profiles.
const INHERIT_ALLOW_PROFILES = new Set(['ads', 'default']);

const ruleApplies = (profile: ProfileRow, rule: OwnDomainRow): boolean => {
  switch (rule.level) {
    case 'account':
      if (rule.acct !== profile.acct) {
        return false;
      }
      break;
    case 'user':
      if (rule.acct !== profile.acct || rule.user !== profile.user) {
        return false;
      }
      break;
    case 'profile':
      return (
        rule.acct === profile.acct &&
        rule.user === profile.user &&
        rule.profile === profile.profile
      );
    default:
      // A level the code does not know (a stale row) never applies.
      return false;
  }

  // At the account and user level, denies hit every profile of the
  // target while allows hit only default and ads.
  return rule.action === 'deny' || INHERIT_ALLOW_PROFILES.has(profile.profile);
};

const mergeOwnRules = (
  profile: ProfileRow,
  rows: OwnDomainRow[],
  globalAllow: readonly OwnDomainRule[],
): OwnDomainRule[] => {
  const merged = new Map<string, OwnDomainRule>();

  // The global allows (nxd-whitelist) seed the merge first: they
  // reach every profile, and an allow already in the map is never
  // overwritten below.
  for (const rule of globalAllow) {
    merged.set(`${rule.below ? 'regex' : 'exact'}:${rule.name}`, rule);
  }

  for (const rule of rows) {
    if (!ruleApplies(profile, rule)) {
      continue;
    }

    const key = `${rule.kind}:${rule.name}`;
    const existing = merged.get(key);
    if (existing?.action === 'allow') {
      continue; // an allow already won this name+kind
    }

    merged.set(key, {
      action: rule.action,
      below: rule.kind === 'regex',
      name: rule.name,
    });
  }

  return [...merged.values()];
};

const parseQpsLimit = (value: string | undefined): number => {
  const parsed = value === undefined ? 0 : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
};

export const buildUsersCdbEntries = (
  db: DatabaseSync,
  globalAllow: readonly OwnDomainRule[] = [],
): { entries: CdbEntry[]; keys: number } => {
  const limits = new Map(
    listLimitRows(db).map((limitRow) => [
      formatLimitRowKey(limitRow),
      limitRow.value,
    ]),
  );

  const debug = new Map<string, number>();
  for (const debugRow of listDebugRows(db)) {
    // Rows come in seq order, so the last row for a user wins.
    debug.set(
      userKey(debugRow.acct, debugRow.user),
      Number(debugRow.epoch) || 0,
    );
  }

  const ownDomainRows = listOwnDomainRows(db);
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

  for (const profile of listProfileRows(db)) {
    const record: UserRecord = {
      accountLimit: parseQpsLimit(limits.get(`@${profile.acct}`)),
      acct: profile.acct,
      categories: buildCategoryMask(getProfileCategories(profile.profile)),
      debugUntil: debug.get(userKey(profile.acct, profile.user)) ?? 0,
      ownRules: mergeOwnRules(profile, ownDomainRows, globalAllow),
      profile: profile.profile,
      statsOff: profile.statsOff,
      threatlogOff: profile.threatlogOff,
      user: profile.user,
      userLimit: parseQpsLimit(limits.get(userKey(profile.acct, profile.user))),
    };

    const value = encodeUserRecord(record);
    push(Buffer.from(profile.sni.toLowerCase(), 'utf8'), value);
    push(
      Buffer.from(
        `u/${profile.acct}/${profile.user}/${profile.profile}`,
        'utf8',
      ),
      value,
    );
  }

  return { entries, keys: entries.length };
};
