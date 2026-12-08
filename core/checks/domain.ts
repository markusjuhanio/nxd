// core/checks/domain.ts — explains a profile's answer for a domain:
// the profile's users.cdb record and the blocklist.cdb decision (the
// same files dnsdist reads), SafeSearch, and the live answer through
// Caddy and dnsdist (DoT). getWhy returns the typed answer; the
// command prints the rows. dnsdist enforces the bundle, so a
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
import { listSafesearchRows } from '../store/catalog.ts';
import { readStore } from '../store/db.ts';
import { readProfileRow } from '../users/users.ts';

// the first 2 items joined with ", ", " (+N-2)" past that, "-" when
// empty. Blank and whitespace-only items are skipped.
const pick = (items: string[]): string => {
  const kept = items.filter((i) => i.trim() !== '');
  if (kept.length === 0) {
    return '-';
  }

  const s = kept.slice(0, 2).join(', ');
  return kept.length > 2 ? `${s} (+${kept.length - 2})` : s;
};

const catsText = (cats: readonly string[]): string =>
  cats.length === 0 ? '-' : cats.join(', ');

export interface WhyData {
  categories: string;
  dom: string;
  lists: string;
  live: string;
  ownAllow: string;
  ownDeny: string;
  prof: string;
  safeSearch: boolean;
  sources: ListSourceHit[];
  usr: string; // "acct/user"
}

export const getWhy = async (
  ctx: ServerContext,
  spec: { account: string; domain: string; profile: string; user: string },
): Promise<WhyData> => {
  const acct = spec.account;
  const usr = spec.user;
  const prof = spec.profile;
  if (!isValidName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  // lowercase, one trailing dot stripped, then the domain regex
  const dom = spec.domain.toLowerCase().replace(/\.$/, '');
  if (!isValidDomainName(dom)) {
    throw new NxdError('invalid', `invalid domain: ${dom}`);
  }

  // the store's profiles row for this acct/user/profile triple —
  // 'profile not found' covers an unknown pair too
  const row = readProfileRow(ctx, acct, usr, prof);
  if (row === null) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(acct, usr, prof)}`,
    );
  }

  // the bundle's view: the profile's users.cdb record (own rules
  // already merged per profile) and the blocklist.cdb decision dnsdist
  // will compute. A profile row with no record is drift — loud, never
  // degraded to a guess.
  const rec = lookupUserRecord(openCurrentCdb(ctx, 'users.cdb'), row);
  if (rec === null) {
    throw new NxdError(
      'not-found',
      `profile not in users.cdb: ${profileKey(acct, usr, prof)}`,
    );
  }
  const decision = decideDomainAccess(
    rec,
    openCurrentCdb(ctx, 'blocklist.cdb'),
    dom,
  );
  const categories = catsText(decodeCategoryMask(rec.categories));
  const lists = catsText(decision.matchedCategories);
  const shown = (r: { below: boolean; name: string }): string =>
    formatOwnDomain(r.below ? 'regex' : 'exact', r.name);
  const ownAllow = pick(decision.ownAllow.map(shown));
  const ownDeny = pick(decision.ownDeny.map(shown));
  const sources =
    decision.matchedCategories.length === 0
      ? []
      : findListSourceHits(ctx, dom, decision.matchedCategories);

  // the live DoT answer with the profile's sni (counts as one query in
  // the profile's stats) — in-process, so the sni never sits in a
  // child's argv; one 3 s window. The last A record is the pick (a CNAME
  // tail reads as the resolved IP or '').
  const sni = row.sni;
  let live: string;
  try {
    const answers = await (ctx.dependencies.dotQuery ?? dotQuery)({
      name: dom,
      servername: sni,
      timeoutMs: 3000,
    });
    live = answers.at(-1) ?? '';
  } catch {
    live = '';
  }

  // SafeSearch answers come from dnsdist for the kids profile; LIVE
  // must equal one stored SafeSearch address (the safesearch table —
  // real addresses only, not every address-shaped word)
  let safeSearch = false;
  if (prof === 'kids' && live !== '') {
    const addrs = new Set(
      (readStore(ctx.dataDb, listSafesearchRows) ?? []).flatMap((r) =>
        r.ips.split(','),
      ),
    );
    safeSearch = addrs.has(live);
  }

  // the decision inputs go back raw; the command builds the
  // answer/reason sentences (the API wants reason as a value, not an
  // English sentence)
  return {
    categories,
    dom,
    lists,
    live,
    ownAllow,
    ownDeny,
    prof,
    safeSearch,
    sources,
    usr: userKey(acct, usr),
  };
};
