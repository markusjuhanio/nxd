// core/cdb/decide.ts — the bundle's domain decision, defined once for
// every consumer (roadmap 2b A5): why reads it now, the one-off
// compare script before stage C and the stage-C dnsdist Lua step all
// answer "would the bundle block this name for this profile" with the
// same code, so they cannot disagree. The lookups mirror what dnsdist
// will do: an exact-name blocklist hit unions both mask bytes, else
// the nearest listed ancestor's "and below" byte decides; own rules
// match verbatim (the writers store canonical lowercase names) with
// allow beating deny beating the blocklist.
import type { ListCategory } from '../store/db.ts';
import type { ProfileRow } from '../store/import.ts';
import type { CdbImage } from './read.ts';
import type { OwnRule, UserRecord } from './records.ts';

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
// reaches a descendant. No hit anywhere → 0. Same shape as dnsdist's
// QName-then-Suffix lookups.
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
// and everything under it). Names compare verbatim — callers pass the
// canonical lowercase form.
export const ownRuleMatches = (
  rules: readonly OwnRule[],
  name: string,
): OwnRule[] => {
  return rules.filter((r) => {
    if (!r.below) {
      return r.name === name;
    }
    return name === r.name || name.endsWith(`.${r.name}`);
  });
};

export interface DomainDecision {
  // every category whose lists contain the name (unfiltered)
  blockCategories: ListCategory[];
  // the bundle's verdict: allow beats deny beats blocklist
  blocked: boolean;
  // blockCategories ∩ the profile's own category set — what actually
  // blocks this profile
  matchedCategories: ListCategory[];
  ownAllow: OwnRule[];
  ownDeny: OwnRule[];
}

// domainDecision(rec, blockCdb, name) — the full decision for one
// users.cdb record: own allows win outright, then own denies, then the
// blocklist categories the profile filters by; anything else is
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

// The users.cdb record for one store profile row: the DoH path key
// first, the DoT SNI key as fallback (the generator writes both). The
// decoded record must name the same user+profile — a key collision
// keeps the first record, so a mismatch means this row's key was taken
// and the fallback gets its chance. No usable record → null (the
// caller decides how loud that is).
export const userRecordFor = (
  usersCdb: CdbImage,
  row: ProfileRow,
): UserRecord | null => {
  for (const key of [row.path, row.sni.toLowerCase()]) {
    const v = cdbLookup(usersCdb, Buffer.from(key, 'utf8'));
    if (v === null) {
      continue;
    }
    const rec = decodeUserRecord(v);
    if (rec.user === row.user && rec.profile === row.profile) {
      return rec;
    }
  }
  return null;
};
