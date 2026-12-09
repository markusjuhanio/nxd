// core/lists/whitelist.ts — the repository-owned global allow list
// (nxd-whitelist). core/lists/custom/nxd-whitelist.txt deploys to the lists
// source directory, and every name becomes an allow rule in every users.cdb
// profile record — one committed line undoes a false block service-wide.
// The file is not a `lists` row: never fetched, never counted in check's
// fetch ok/total. An edit lands on the next bundle-build or any store write
// because buildUsersCdbEntries reads it at build time. Lines use the
// blocklist parser (`||name^` = name and below, bare name = exact) and keep
// the own-domain rule: an allow beats a deny, SafeSearch stays on.
import { join } from 'node:path';

import type { OwnDomainRule } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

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
