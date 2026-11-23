// core/checks/domain.ts — explains a profile's answer for a domain: the profile's
// users.cdb record and the blocklist.cdb decision (the same files
// dnsdist reads), SafeSearch, and the live answer
// through Caddy and dnsdist (DoT). getWhy returns the typed answer;
// the command prints the rows. dnsdist enforces the bundle, so a
// disagreement between `answer` (live) and `reason` (the bundle's
// decision) is a bug, not drift.
import type { ServerContext } from '../runtime/context.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { domainDecision, userRecordFor } from '../cdb/decide.ts';
import { maskCategories } from '../cdb/records.ts';
import { ownDomainShown, validDomain, validName } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { listSafesearchRows, readStore } from '../store/db.ts';
import { resolveStoreUser, storeProfileRow } from '../users/users.ts';

// why.sh:39-41 — first 2 joined ", ", " (+N-2)" past that, "-" when
// empty. awk NF skips blank/whitespace-only records.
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
  usr: string;
}

export const getWhy = async (
  ctx: ServerContext,
  spec: { domain: string; profile: string; user: string },
): Promise<WhyData> => {
  // why.sh:14 — resolveUser only; unknown names fall through to the row
  // lookup's 'profile not found' (no existence check). The store's
  // users table feeds the resolution since b3-2.
  const usr = resolveStoreUser(ctx, spec.user);
  const prof = spec.profile;
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // why.sh:16-17 — lowercase, strip one trailing dot, then the domain re
  const dom = spec.domain.toLowerCase().replace(/\.$/, '');
  if (!validDomain(dom)) {
    throw new NxdError('invalid', `invalid domain: ${dom}`);
  }
  // why.sh:18-19 — the users.lua row for this user+profile pair, now
  // the store's profiles row (roadmap 2 b3-2)
  const row = storeProfileRow(ctx, usr, prof);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }

  // A5 — the bundle's view: the profile's users.cdb record (own rules
  // already merged per profile) and the blocklist.cdb decision dnsdist
  // will compute. A profile row with no record is drift — loud, never
  // degraded to a guess.
  const rec = userRecordFor(currentCdb(ctx, 'users.cdb'), row);
  if (rec === null) {
    throw new NxdError('not-found', `profile not in users.cdb: ${usr}/${prof}`);
  }
  const decision = domainDecision(rec, currentCdb(ctx, 'blocklist.cdb'), dom);
  const categories = catsText(maskCategories(rec.categories));
  const lists = catsText(decision.matchedCategories);
  const shown = (r: { below: boolean; name: string }): string =>
    ownDomainShown(r.below ? 'regex' : 'exact', r.name);
  const ownAllow = pick(decision.ownAllow.map(shown));
  const ownDeny = pick(decision.ownDeny.map(shown));

  // why.sh:48 — the live DoT answer with the profile's sni (counts as one
  // query in the profile's stats)
  const sni = row.sni;
  let live: string;
  try {
    const r = await run(
      [
        bin.dig,
        '+tls',
        `+tls-hostname=${sni}`,
        '@127.0.0.1',
        '-p',
        '853',
        '+short',
        '+time=3',
        '+tries=1',
        dom,
        'A',
      ],
      { allowFail: true, runner: ctx.runner, stderr: 'ignore' },
    );
    // tail -n1 then $( ): drop one trailing newline, take the last line
    const s = r.stdout.endsWith('\n') ? r.stdout.slice(0, -1) : r.stdout;
    live = s.split('\n').at(-1) ?? '';
  } catch {
    live = '';
  }

  // why.sh:49-50 — SafeSearch answers come from dnsdist for the kids
  // profile; LIVE must equal one stored SafeSearch address (the
  // safesearch table — stricter than the old file-text token scan:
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

  // why.sh:52-63 — the decision inputs go back raw; the command builds
  // the answer/reason sentences (the API wants reason as a value, not
  // an English sentence)
  return {
    categories,
    dom,
    lists,
    live,
    ownAllow,
    ownDeny,
    prof,
    safeSearch,
    usr,
  };
};
