// core/checks/domain.ts — explains a profile's answer for a domain:
// the profile's users.cdb record and the blocklist.cdb decision (the
// same files dnsdist reads), SafeSearch, and the live answer through
// Caddy and dnsdist (DoT). dnsdist enforces the bundle, so a
// disagreement between `answer` (live) and `reason` (the bundle's
// decision) is a bug, not drift.
import type { ListSourceHit } from '../lists/provenance.ts';
import type { ServerContext } from '../runtime/context.ts';

import { openCurrentCdb } from '../cdb/bundle.ts';
import { decideDomainAccess, lookupUserRecord } from '../cdb/decide.ts';
import { decodeCategoryMask } from '../cdb/records.ts';
import { dotQuery } from '../dnsdist/dot.ts';
import { findListSourceHits } from '../lists/provenance.ts';
import { profileKey, userKey } from '../pure/format.ts';
import {
  formatOwnDomain,
  isValidDomainName,
  isValidName,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { listSafesearchRows } from '../store/tables/safesearch.ts';
import { readProfileRow } from '../users/users.ts';

// the first 2 items joined with ", ", " (+N-2)" past that, "-" when
// empty. Blank and whitespace-only items are skipped.
const formatFirstTwoItems = (items: string[]): string => {
  const kept = items.filter((item) => item.trim() !== '');
  if (kept.length === 0) {
    return '-';
  }

  const text = kept.slice(0, 2).join(', ');
  return kept.length > 2 ? `${text} (+${kept.length - 2})` : text;
};

const formatCategoryList = (categories: readonly string[]): string =>
  categories.length === 0 ? '-' : categories.join(', ');

export interface WhyData {
  categories: string;
  domain: string;
  lists: string;
  liveAnswer: string;
  ownAllow: string;
  ownDeny: string;
  profile: string;
  safeSearch: boolean;
  sources: ListSourceHit[];
  user: string; // "acct/user"
}

export const getWhy = async (
  context: ServerContext,
  spec: { account: string; domain: string; profile: string; user: string },
): Promise<WhyData> => {
  const account = spec.account;
  const user = spec.user;
  const profile = spec.profile;
  if (!isValidName(profile)) {
    throw new NxdError('invalid', `invalid name: ${profile}`);
  }

  // lowercase, one trailing dot stripped, then the domain regex
  const domain = spec.domain.toLowerCase().replace(/\.$/, '');
  if (!isValidDomainName(domain)) {
    throw new NxdError('invalid', `invalid domain: ${domain}`);
  }

  // the store's profiles row for this account/user/profile triple —
  // 'profile not found' covers an unknown pair too
  const row = readProfileRow(context, account, user, profile);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  // the bundle's view: the profile's users.cdb record (own rules
  // already merged per profile) and the blocklist.cdb decision dnsdist
  // will compute. A profile row with no record is drift — loud, never
  // degraded to a guess.
  const userRecord = lookupUserRecord(
    openCurrentCdb(context, 'users.cdb'),
    row,
  );
  if (userRecord === null) {
    throw new NxdError(
      'not-found',
      `profile not in users.cdb: ${profileKey(account, user, profile)}`,
    );
  }
  const decision = decideDomainAccess(
    userRecord,
    openCurrentCdb(context, 'blocklist.cdb'),
    domain,
  );
  const categories = formatCategoryList(
    decodeCategoryMask(userRecord.categories),
  );
  const lists = formatCategoryList(decision.matchedCategories);
  const formatOwnRule = (rule: { below: boolean; name: string }): string =>
    formatOwnDomain(rule.below ? 'regex' : 'exact', rule.name);
  const ownAllow = formatFirstTwoItems(decision.ownAllow.map(formatOwnRule));
  const ownDeny = formatFirstTwoItems(decision.ownDeny.map(formatOwnRule));
  const sources =
    decision.matchedCategories.length === 0
      ? []
      : findListSourceHits(context, domain, decision.matchedCategories);

  // the live DoT answer with the profile's sni — in-process, so the
  // sni never sits in a child's argv; one 3 s window. The last A
  // record is the pick (a CNAME tail reads as the resolved IP or '').
  const sni = row.sni;
  let liveAnswer: string;
  try {
    const answers = await (context.dependencies.dotQuery ?? dotQuery)({
      name: domain,
      servername: sni,
      timeoutMs: 3000,
    });
    liveAnswer = answers.at(-1) ?? '';
  } catch {
    liveAnswer = '';
  }

  // SafeSearch answers come from dnsdist for the kids profile; the live
  // answer must equal one stored SafeSearch address (real addresses
  // only, not every address-shaped word)
  let safeSearch = false;
  if (profile === 'kids' && liveAnswer !== '') {
    const safeSearchAddresses = new Set(
      (readStore(context.dataDb, listSafesearchRows) ?? []).flatMap((row) =>
        row.ips.split(','),
      ),
    );
    safeSearch = safeSearchAddresses.has(liveAnswer);
  }

  // the decision inputs go back raw; the command builds the
  // answer/reason sentences (the API wants reason as a value, not an
  // English sentence)
  return {
    categories,
    domain,
    lists,
    liveAnswer,
    ownAllow,
    ownDeny,
    profile,
    safeSearch,
    sources,
    user: userKey(account, user),
  };
};
