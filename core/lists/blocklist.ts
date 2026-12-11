// core/lists/blocklist.ts — build the blocklist.cdb records from the
// downloaded lists. every lists-table row contributes its file at
// listsDir/buildListFileName(url); a missing file only counts in the stats
// (a persistently failing list contributes its last good file or none, and
// the `lists` check row already flags it). lines are normalized (lowercase,
// no trailing dot) and classified: `||name^` covers the name and below, a
// bare name or hosts `ip name` pair the exact name. names are validated
// like the fetcher's countListNames, then sort on disk in a temporary
// SQLite table and merge: same-name rows OR into two category masks, and a
// listed child's below-mask carries every listed ancestor's mask because
// dnsdist's first match is the most specific listed name. records stream
// out as they merge; the database lives only for the pass.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { CdbEntry } from '../cdb/write.ts';

import { encodeDnsWireName, reverseDomainLabels } from '../cdb/names.ts';
import {
  CATEGORY_BIT_POSITIONS,
  encodeBlocklistValue,
} from '../cdb/records.ts';
import { isValidDomainName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { listListSourceRows } from '../store/tables/lists.ts';
import { buildListFileName } from './sources.ts';

export interface BlocklistStats {
  files: number; // list files read
  missing: number; // list rows without a downloaded file
  names: number; // emitted records (unique merged names)
  skipped: number; // non-empty lines that were not names
}

export const LIST_RULE_KIND_BELOW = 1;
const LIST_RULE_KIND_EXACT = 0;

const normalizeListName = (text: string): string | null => {
  const name = text.toLowerCase().replace(/\.$/, '');
  if (!isValidDomainName(name)) {
    return null;
  }
  return name;
};

// parse one list line into a (name, kind) pair, null for a skipped non-name
// line, or undefined for a blank line. an adblock `||name^` is "name and
// below"; a bare `name` and a hosts `ip name` pair are exact. `@@` exceptions,
// comment/header lines and text that is not a name are skipped. this is the
// single list-line parse rule (conventions Repo checklist); whitelist.ts
// reuses it for nxd-whitelist.
export const parseListLine = (
  rawLine: string,
): { kind: number; name: string } | null | undefined => {
  const line = rawLine.trim();
  if (line === '') {
    return undefined;
  }

  if (line.startsWith('||')) {
    const terminatorIndex = line.indexOf('^', 2);
    if (terminatorIndex === -1) {
      return null;
    }
    const name = normalizeListName(line.slice(2, terminatorIndex));
    if (name === null) {
      return null;
    }
    return { kind: LIST_RULE_KIND_BELOW, name };
  }

  if (
    line.startsWith('!') ||
    line.startsWith('#') ||
    line.startsWith('@@') ||
    line.startsWith('[') ||
    line.startsWith(';')
  ) {
    return null;
  }

  const fields = line.split(/\s+/);
  let candidate: string;
  if (/^[0-9a-fA-F.:]+$/.test(fields[0] ?? '') && fields.length > 1) {
    candidate = fields[1] ?? '';
  } else {
    candidate = fields[0] ?? '';
  }
  const name = normalizeListName(candidate);
  if (name === null) {
    return null;
  }
  return { kind: LIST_RULE_KIND_EXACT, name };
};

// in reverseDomainLabels order, every ancestor of a name is a prefix of the
// name's own reverse name ('com.example' < 'com.example.x'), so sorting keeps
// a name's listed ancestors immediately before it.
const isDomainAncestor = (
  ancestorReverseName: string,
  reverseName: string,
): boolean => {
  return (
    reverseName === ancestorReverseName ||
    reverseName.startsWith(`${ancestorReverseName}.`)
  );
};

// the streaming generator: parse every list into the temporary sort table,
// then emit one record per unique name in parent-first order. the ancestor
// stack carries the effective "and below" masks so a listed child inherits
// them transitively.
export const buildBlocklistEntries = function* buildBlocklistEntries(
  database: DatabaseSync,
  listsDir: string,
  stats: BlocklistStats,
): Generator<CdbEntry> {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'nxd-blocklist-'));
  const sortDatabase = new DatabaseSync(
    join(temporaryDirectory, 'sort.sqlite'),
  );
  try {
    sortDatabase.exec(
      'CREATE TABLE names (' +
        'name TEXT NOT NULL, rev TEXT NOT NULL, ' +
        'cat INTEGER NOT NULL, kind INTEGER NOT NULL)',
    );
    const insertName = sortDatabase.prepare(
      'INSERT INTO names (name, rev, cat, kind) VALUES (?, ?, ?, ?)',
    );
    sortDatabase.exec('BEGIN');
    try {
      for (const row of listListSourceRows(database)) {
        const categoryBit = CATEGORY_BIT_POSITIONS.get(row.category);
        if (categoryBit === undefined) {
          throw new NxdError(
            'invalid',
            `blocklist: unknown category ${row.category}`,
          );
        }

        const listFilePath = join(listsDir, buildListFileName(row.url));
        if (!existsSync(listFilePath)) {
          stats.missing++;
          continue;
        }

        stats.files++;
        for (const rawLine of readFileSync(listFilePath, 'utf8').split('\n')) {
          const parsed = parseListLine(rawLine);
          if (parsed === undefined) {
            continue;
          }
          if (parsed === null) {
            stats.skipped++;
            continue;
          }
          insertName.run(
            parsed.name,
            reverseDomainLabels(parsed.name),
            categoryBit,
            parsed.kind,
          );
        }
      }

      sortDatabase.exec('COMMIT');
    } catch (err) {
      sortDatabase.exec('ROLLBACK');
      throw err;
    }

    // merge same-name rows per kind: SUM(DISTINCT 1 << cat) works as a
    // bitwise OR because each category bit lands exactly once.
    const selectMergedNames = sortDatabase.prepare(
      'SELECT name, rev, ' +
        'COALESCE(SUM(DISTINCT CASE WHEN kind = 0 THEN 1 << cat END), 0) AS exact, ' +
        'COALESCE(SUM(DISTINCT CASE WHEN kind = 1 THEN 1 << cat END), 0) AS below ' +
        'FROM names GROUP BY name ORDER BY rev',
    );

    const ancestorStack: {
      effectiveBelowMask: number;
      reverseName: string;
    }[] = [];
    for (const mergedRow of selectMergedNames.iterate()) {
      const row = mergedRow as {
        below: number;
        exact: number;
        name: string;
        rev: string;
      };

      let ancestor = ancestorStack.at(-1);
      while (
        ancestor !== undefined &&
        !isDomainAncestor(ancestor.reverseName, row.rev)
      ) {
        ancestorStack.pop();
        ancestor = ancestorStack.at(-1);
      }

      const effectiveBelowMask =
        row.below | (ancestor?.effectiveBelowMask ?? 0);
      ancestorStack.push({ effectiveBelowMask, reverseName: row.rev });

      stats.names++;
      yield {
        key: encodeDnsWireName(row.name),
        value: encodeBlocklistValue(row.exact, effectiveBelowMask),
      };
    }
  } finally {
    sortDatabase.close();
    rmSync(temporaryDirectory, { force: true, recursive: true });
  }
};
