// core/lists/provenance.ts — find which downloaded list files contain a
// domain for `why`. the CDB keeps only category masks, so this reads the same
// files lists-update writes and applies the shared line parse plus the shared
// exact/and-below match rule.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';
import type { ListCategory } from '../store/tables/lists.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { readStore } from '../store/db.ts';
import { listListSourceRows } from '../store/tables/lists.ts';
import { LIST_RULE_KIND_BELOW, parseListLine } from './blocklist.ts';
import { buildListFileName } from './sources.ts';

export interface ListSourceHit {
  category: ListCategory;
  url: string;
}

const listTextContainsDomain = (text: string, domain: string): boolean => {
  for (const rawLine of text.split('\n')) {
    const parsed = parseListLine(rawLine);
    if (parsed.status !== 'rule') {
      continue;
    }
    if (
      hostMatchesNameRule(
        domain,
        parsed.name,
        parsed.kind === LIST_RULE_KIND_BELOW,
      )
    ) {
      return true;
    }
  }
  return false;
};

export const findListSourceHits = (
  context: ServerContext,
  domain: string,
  categories: readonly ListCategory[],
): ListSourceHit[] => {
  const wantedCategories = new Set(categories);
  if (wantedCategories.size === 0) {
    return [];
  }
  const hits: ListSourceHit[] = [];

  const rows = readStore(context.dataDb, listListSourceRows) ?? [];
  for (const row of rows) {
    if (!wantedCategories.has(row.category)) {
      continue;
    }

    const text = readIfExists(
      join(context.listsDir, buildListFileName(row.url)),
    );
    if (text === null) {
      continue;
    }

    if (listTextContainsDomain(text, domain)) {
      hits.push({ category: row.category, url: row.url });
    }
  }

  return hits;
};
