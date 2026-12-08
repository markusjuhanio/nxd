// core/lists/whitelist.ts — the repo-owned global allow list
// (nxd-whitelist). core/lists/custom/nxd-whitelist.txt deploys to
// ctx.listsSrcDir, and every name in it lands as an allow rule in
// every users.cdb profile record — a false flag in any blocklist is
// undone for the whole service with one committed line.
//
// The file is not a `lists` row: it is never fetched and never
// counted in check's fetch ok/total. An edit takes effect on the
// next bundle-build or any store write (buildUsersCdbEntries reads it at
// build time). The lines parse with the blocklist rule
// (parseListLine — a `||name^` covers the name and everything below
// it, a bare name is exact) and carry the same allow-beats-deny,
// never-beats-SafeSearch semantics as own-domain allows.
import { join } from 'node:path';

import type { OwnDomainRule } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { KIND_BELOW, parseListLine } from './blocklist.ts';

const WHITELIST_FILE = 'nxd-whitelist.txt';

export const whitelistRules = (ctx: ServerContext): OwnDomainRule[] => {
  const text = readIfExists(join(ctx.listsSrcDir, WHITELIST_FILE));
  if (text === null) {
    return [];
  }

  const rules: OwnDomainRule[] = [];
  for (const raw of text.split('\n')) {
    const parsed = parseListLine(raw);
    if (parsed === null || parsed === undefined) {
      continue;
    }
    rules.push({
      action: 'allow',
      below: parsed.kind === KIND_BELOW,
      name: parsed.name,
    });
  }
  return rules;
};

// The whitelist-hit predicate shared by scanPrecheck and
// scanEntryAdd: a 'below' rule covers the name and everything under
// it, an exact rule only the name itself.
export const whitelistHit = (rules: OwnDomainRule[], host: string): boolean =>
  rules.some((rule) => hostMatchesNameRule(host, rule.name, rule.below));
