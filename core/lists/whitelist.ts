// core/lists/whitelist.ts — the repository-owned global allow list
// (nxd-whitelist). core/lists/custom/nxd-whitelist.txt deploys to the lists
// source directory, and every name in it becomes an allow rule in every
// users.cdb profile record. This undoes a false block for the whole service
// with one committed line.
//
// The file is not a `lists` row: it is never fetched and never counted in
// check's fetch ok/total. An edit takes effect on the next bundle-build or
// any store write because buildUsersCdbEntries reads it at build time. The
// lines use the blocklist parser: `||name^` covers the name and everything
// below it, while a bare name is exact. They keep the same rule as
// own-domain allows: an allow beats a deny, and SafeSearch stays on.
import { join } from 'node:path';

import type { OwnDomainRule } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { LIST_RULE_KIND_BELOW, parseListLine } from './blocklist.ts';

const WHITELIST_FILE_NAME = 'nxd-whitelist.txt';

export const readWhitelistRules = (context: ServerContext): OwnDomainRule[] => {
  const text = readIfExists(join(context.listsSrcDir, WHITELIST_FILE_NAME));
  if (text === null) {
    return [];
  }

  const rules: OwnDomainRule[] = [];
  for (const rawLine of text.split('\n')) {
    const parsed = parseListLine(rawLine);
    if (parsed === null || parsed === undefined) {
      continue;
    }
    rules.push({
      action: 'allow',
      below: parsed.kind === LIST_RULE_KIND_BELOW,
      name: parsed.name,
    });
  }
  return rules;
};

// The whitelist-hit predicate shared by scanPrecheck and addScanEntry: a
// 'below' rule covers the name and everything under it; an exact rule covers
// only the name itself.
export const isWhitelistedHost = (
  rules: OwnDomainRule[],
  host: string,
): boolean =>
  rules.some((rule) => hostMatchesNameRule(host, rule.name, rule.below));
