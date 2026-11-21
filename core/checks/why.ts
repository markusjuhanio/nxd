// why.ts — explains a profile's answer for a domain: the profile's
// users.cdb record and the blocklist.cdb decision (the same files
// dnsdist will read — roadmap 2b A5), SafeSearch, and the live answer
// through Caddy and dnsdist (DoT). getWhy returns the typed answer;
// the command prints the rows. Pi-hole still does the blocking, so a
// disagreement between `answer` (live) and `reason` (the bundle's
// decision) is the stage-C drift signal, not an error.
import type { ServerContext } from '../runtime/context.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { domainDecision, userRecordFor } from '../cdb/decide.ts';
import { maskCategories } from '../cdb/records.ts';
import { ownDomainShown, validDomain, validName } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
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
  answer: string;
  categories: string;
  dom: string;
  lists: string;
  ownAllow: string;
  ownDeny: string;
  prof: string;
  reason: string;
  safesearch: string;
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
  // profile; LIVE must equal one whole address token of safesearch.lua
  let ss = '-';
  if (prof === 'kids' && live !== '') {
    const safeText = readIfExists(ctx.safesearchLua) ?? '';
    const tokens = new Set(
      [...safeText.matchAll(/[0-9a-f.:]+/g)].map((m) => m[0]),
    );
    if (tokens.has(live)) {
      ss = 'yes (answered by dnsdist)';
    }
  }

  // why.sh:52-63 — answer stays the live result; reason states the
  // bundle's decision (allow → deny → blocklist → allowed), so a
  // bundle/live disagreement shows as answer and reason contradicting
  // each other. SafeSearch still wins for kids: dnsdist answers before
  // any blocking.
  let answer: string;
  let reason: string;
  if (live === '') {
    answer = 'no answer';
    reason = 'no address (name does not exist, or the query failed)';
  } else if (ss !== '-') {
    answer = live;
    reason = 'SafeSearch';
  } else {
    answer = live === '0.0.0.0' ? '0.0.0.0 (blocked)' : live;
    if (ownAllow !== '-') {
      reason = 'own allow rule';
    } else if (ownDeny !== '-') {
      reason = 'own deny rule';
    } else if (lists !== '-') {
      reason = 'blocklist';
    } else {
      reason = 'allowed (no rule matches)';
    }
  }

  return {
    answer,
    categories,
    dom,
    lists,
    ownAllow,
    ownDeny,
    prof,
    reason,
    safesearch: ss,
    usr,
  };
};
