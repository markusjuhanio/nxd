// The bundle's domain decision, defined once for every consumer: the
// why command and the dnsdist lookup step both answer "would the bundle
// block this name for this profile" with the same logic, so they cannot
// disagree. The lookups mirror what dnsdist does: an exact-name
// blocklist hit unions both mask bytes, else the nearest listed
// ancestor's "and below" byte decides; own rules match exactly as stored
// (the writers store canonical lowercase names). Allow wins over deny,
// and deny wins over the blocklist.
import type { ListCategory, ProfileRow } from '../store/db.ts';
import type { CdbImage } from './read.ts';
import type { OwnRule, UserRecord } from './records.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { wireName } from './names.ts';
import { cdbLookup } from './read.ts';
import {
  decodeBlockValue,
  decodeUserRecord,
  maskCategories,
} from './records.ts';

// blocklist.cdb's answer for `name` as one category mask: an exact-name
// hit contributes both bytes (the name itself is listed, and everything
// below it); a miss walks the proper ancestors parent-first and takes
// the first hit's below byte only — an ancestor's exact byte never
// reaches a descendant. If nothing hits, the result is 0. This is the
// same lookup order dnsdist uses: first the full query name, then its
// suffixes.
export const blocklistMask = (cdb: CdbImage, name: string): number => {
  const exact = cdbLookup(cdb, wireName(name));
  if (exact !== null) {
    const v = decodeBlockValue(exact);
    return v.exact | v.below;
  }
  let rest = name;
  for (;;) {
    const dot = rest.indexOf('.');
    if (dot === -1) {
      return 0;
    }
    rest = rest.slice(dot + 1);
    const hit = cdbLookup(cdb, wireName(rest));
    if (hit !== null) {
      return decodeBlockValue(hit).below;
    }
  }
};

// The record's own rules matching `name`: below=false is the exact
// kind (name only), below=true the regex kind ((\.|^)name$ — the name
// and everything under it). Names compare exactly as stored — callers
// pass the canonical lowercase form.
export const ownRuleMatches = (
  rules: readonly OwnRule[],
  name: string,
): OwnRule[] => {
  return rules.filter((r) => hostMatchesNameRule(name, r.name, r.below));
};

export interface DomainDecision {
  // every category whose lists contain the name (unfiltered)
  blockCategories: ListCategory[];
  // the bundle's verdict: allow wins over deny, and deny wins over
  // the blocklist
  blocked: boolean;
  // categories present in both blockCategories and the profile's own
  // category set — what actually blocks this profile
  matchedCategories: ListCategory[];
  ownAllow: OwnRule[];
  ownDeny: OwnRule[];
}

// domainDecision(rec, blockCdb, name) — the full decision for one
// users.cdb record: own allow rules win outright, then own deny rules,
// then the blocklist categories the profile uses; anything else is
// allowed. `name` is the canonical lowercase query name.
export const domainDecision = (
  rec: UserRecord,
  blockCdb: CdbImage,
  name: string,
): DomainDecision => {
  const ownAllow = ownRuleMatches(
    rec.ownRules.filter((r) => r.action === 'allow'),
    name,
  );
  const ownDeny = ownRuleMatches(
    rec.ownRules.filter((r) => r.action === 'deny'),
    name,
  );

  const blockCategories = maskCategories(blocklistMask(blockCdb, name));
  const profileCats = new Set(maskCategories(rec.categories));
  const matchedCategories = blockCategories.filter((c) => profileCats.has(c));

  const blocked =
    ownAllow.length === 0 &&
    (ownDeny.length > 0 || matchedCategories.length > 0);

  return {
    blockCategories,
    blocked,
    matchedCategories,
    ownAllow,
    ownDeny,
  };
};

// The users.cdb record for one store profile row, looked up by the SNI
// key — the DoH credential. The decoded record must name the same
// acct+user+profile — a key collision keeps the first record, so a
// mismatch means this row's key was taken. No usable record means
// null; the caller decides whether to report it.
export const userRecordFor = (
  usersCdb: CdbImage,
  row: ProfileRow,
): UserRecord | null => {
  const v = cdbLookup(usersCdb, Buffer.from(row.sni.toLowerCase(), 'utf8'));
  if (v === null) {
    return null;
  }
  const rec = decodeUserRecord(v);
  if (
    rec.acct === row.acct &&
    rec.user === row.user &&
    rec.profile === row.profile
  ) {
    return rec;
  }
  return null;
};
