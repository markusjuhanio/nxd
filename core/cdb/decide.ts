// The bundle's domain decision, defined once for every consumer: the
// why command and the dnsdist lookup step both answer "would the bundle
// block this name for this profile" with the same logic, so they cannot
// disagree. The lookups mirror what dnsdist does: an exact-name
// blocklist hit unions both mask bytes, else the nearest listed
// ancestor's "and below" byte decides; own rules match exactly as stored
// (the writers store canonical lowercase names). Allow wins over deny,
// and deny wins over the blocklist.
import type { ListCategory } from '../store/tables/lists.ts';
import type { ProfileRow } from '../store/tables/users.ts';
import type { CdbImage } from './read.ts';
import type { OwnDomainRule, UserRecord } from './records.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { encodeDnsWireName } from './names.ts';
import { lookupCdbValue } from './read.ts';
import {
  decodeBlocklistValue,
  decodeCategoryMask,
  decodeUserRecord,
} from './records.ts';

// blocklist.cdb's answer for `name` as one category mask: an exact-name
// hit contributes both bytes (the name itself is listed, and everything
// below it); a miss walks the proper ancestors parent-first and takes
// the first hit's below byte only — an ancestor's exact byte never
// reaches a descendant. If nothing hits, the result is 0. This is the
// same lookup order dnsdist uses: first the full query name, then its
// suffixes.
export const lookupBlocklistMask = (cdb: CdbImage, name: string): number => {
  const exactHit = lookupCdbValue(cdb, encodeDnsWireName(name));
  if (exactHit !== null) {
    const decodedValue = decodeBlocklistValue(exactHit);
    return decodedValue.exact | decodedValue.below;
  }
  let ancestorName = name;
  for (;;) {
    const dot = ancestorName.indexOf('.');
    if (dot === -1) {
      return 0;
    }
    ancestorName = ancestorName.slice(dot + 1);
    const ancestorHit = lookupCdbValue(cdb, encodeDnsWireName(ancestorName));
    if (ancestorHit !== null) {
      return decodeBlocklistValue(ancestorHit).below;
    }
  }
};

// The record's own rules matching `name`: below=false is the exact
// kind (name only), below=true the regex kind ((\.|^)name$ — the name
// and everything under it). Names compare exactly as stored — callers
// pass the canonical lowercase form.
export const findMatchingOwnRules = (
  rules: readonly OwnDomainRule[],
  name: string,
): OwnDomainRule[] => {
  return rules.filter((rule) =>
    hostMatchesNameRule(name, rule.name, rule.below),
  );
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
  ownAllow: OwnDomainRule[];
  ownDeny: OwnDomainRule[];
}

// decideDomainAccess(rec, blockCdb, name) — the full decision for one
// users.cdb record: own allow rules win outright, then own deny rules,
// then the blocklist categories the profile uses; anything else is
// allowed. `name` is the canonical lowercase query name.
export const decideDomainAccess = (
  userRecord: UserRecord,
  blockCdb: CdbImage,
  name: string,
): DomainDecision => {
  const ownAllow = findMatchingOwnRules(
    userRecord.ownRules.filter((rule) => rule.action === 'allow'),
    name,
  );
  const ownDeny = findMatchingOwnRules(
    userRecord.ownRules.filter((rule) => rule.action === 'deny'),
    name,
  );

  const blockCategories = decodeCategoryMask(
    lookupBlocklistMask(blockCdb, name),
  );
  const profileCategories = new Set(decodeCategoryMask(userRecord.categories));
  const matchedCategories = blockCategories.filter((category) =>
    profileCategories.has(category),
  );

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
export const lookupUserRecord = (
  usersCdb: CdbImage,
  row: ProfileRow,
): UserRecord | null => {
  const encodedRecord = lookupCdbValue(
    usersCdb,
    Buffer.from(row.sni.toLowerCase(), 'utf8'),
  );
  if (encodedRecord === null) {
    return null;
  }
  const userRecord = decodeUserRecord(encodedRecord);
  if (
    userRecord.acct === row.acct &&
    userRecord.user === row.user &&
    userRecord.profile === row.profile
  ) {
    return userRecord;
  }
  return null;
};
