// core/lists/provenance.ts — finds which downloaded list files contain
// a domain, for `why`. The CDB keeps only category masks, so this reads
// the same files lists-update writes and applies the shared line parse
// plus the shared exact/and-below match rule.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';
import type { ListCategory } from '../store/db.ts';

import { hostMatchesNameRule } from '../pure/validate.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { listListSourceRows } from '../store/catalog.ts';
import { readStore } from '../store/db.ts';
import { KIND_BELOW, parseListLine } from './blocklist.ts';
import { listFileName } from './sources.ts';

export interface ListSourceHit {
  category: ListCategory;
  url: string;
}

export const listSourceHits = (
  ctx: ServerContext,
  domain: string,
  categories: readonly ListCategory[],
): ListSourceHit[] => {
  const wanted = new Set(categories);
  const hits: ListSourceHit[] = [];
  if (wanted.size === 0) {
    return hits;
  }

  const rows = readStore(ctx.dataDb, listListSourceRows) ?? [];
  for (const row of rows) {
    if (!wanted.has(row.category)) {
      continue;
    }

    const text = readIfExists(join(ctx.listsDir, listFileName(row.url)));
    if (text === null) {
      continue;
    }

    for (const raw of text.split('\n')) {
      const parsed = parseListLine(raw);
      if (parsed === null || parsed === undefined) {
        continue;
      }
      if (
        !hostMatchesNameRule(domain, parsed.name, parsed.kind === KIND_BELOW)
      ) {
        continue;
      }
      hits.push({ category: row.category, url: row.url });
      break;
    }
  }

  return hits;
};
