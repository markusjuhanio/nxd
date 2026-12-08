// core/lists/blocklist.ts — build the blocklist.cdb records from the
// downloaded lists. Every row of the lists table contributes its file at
// listsDir/buildListFileName(url). A missing file only counts in the stats:
// a persistently failing list contributes its last good file (or none), and
// the `lists` check row already flags it.
//
// Lines are normalized (lowercase, no trailing dot) and classified: an
// adblock `||name^` covers the name and everything below it; a bare name and
// a hosts `ip name` pair cover the exact name only. Names are validated like
// the fetcher's countListNames, then sorted on disk in a temporary SQLite
// table and merged. Rows for the same name OR together into one record's two
// category masks. A listed child's "and below" mask also carries every listed
// ancestor's mask because dnsdist's first match is the most specific listed
// name, so the child must answer for the ancestors above it. Records stream
// out as they merge; the temporary database lives only for the iteration.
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
import {
  listActiveScanEntryRows,
  listListSourceRows,
} from '../store/catalog.ts';
import { buildListFileName } from './sources.ts';

export interface BlocklistStats {
  files: number; // List files read.
  missing: number; // List rows without a downloaded file.
  names: number; // Emitted records (unique merged names).
  skipped: number; // Non-empty lines that were not names.
}

export const LIST_RULE_KIND_BELOW = 1;
const LIST_RULE_KIND_EXACT = 0;

const normalizeListName = (text: string): string | null => {
  const name = text.toLowerCase().replace(/\.$/, '');
  return isValidDomainName(name) ? name : null;
};

// Parse one list line into a (name, kind) pair, null for a skipped non-name
// line, or undefined for a blank line. An adblock `||name^` is "name and
// below"; a bare `name` and a hosts `ip name` pair are exact. `@@` exceptions,
// comment/header lines and text that is not a name are skipped. This is the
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
    const name =
      terminatorIndex === -1
        ? null
        : normalizeListName(line.slice(2, terminatorIndex));
    return name === null ? null : { kind: LIST_RULE_KIND_BELOW, name };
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
  const candidate =
    /^[0-9a-fA-F.:]+$/.test(fields[0] ?? '') && fields.length > 1
      ? (fields[1] ?? '')
      : (fields[0] ?? '');
  const name = normalizeListName(candidate);
  return name === null ? null : { kind: LIST_RULE_KIND_EXACT, name };
};

// In reverseDomainLabels order, every ancestor of a name is a prefix of the
// name's own reverse name ('com.example' < 'com.example.x'), so sorting keeps
// a name's listed ancestors immediately before it.
const isDomainAncestor = (
  ancestorReverseName: string,
  reverseName: string,
): boolean =>
  reverseName === ancestorReverseName ||
  reverseName.startsWith(`${ancestorReverseName}.`);

// The streaming generator: parse every list into the temporary sort table,
// then emit one record per unique name in parent-first order. The ancestor
// stack carries the effective "and below" masks so a listed child inherits
// them transitively. Active unexpired scan_entries rows join the same table
// as threat-category "and below" records; the merge, dedup and ancestor logic
// treats them like a list line.
export const buildBlocklistEntries = (
  db: DatabaseSync,
  listsDir: string,
  stats: BlocklistStats,
  nowMilliseconds: number,
): Iterable<CdbEntry> => {
  const createEntryGenerator = function* (): Generator<CdbEntry> {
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
        for (const row of listListSourceRows(db)) {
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
          for (const rawLine of readFileSync(listFilePath, 'utf8').split(
            '\n',
          )) {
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

        const threatBit = CATEGORY_BIT_POSITIONS.get('threat');
        if (threatBit === undefined) {
          throw new NxdError('invalid', 'blocklist: unknown category threat');
        }

        for (const row of listActiveScanEntryRows(db, nowMilliseconds)) {
          const name = normalizeListName(row.host);
          if (name === null) {
            stats.skipped++;
            continue;
          }
          insertName.run(
            name,
            reverseDomainLabels(name),
            threatBit,
            LIST_RULE_KIND_BELOW,
          );
        }

        sortDatabase.exec('COMMIT');
      } catch (err) {
        sortDatabase.exec('ROLLBACK');
        throw err;
      }

      // Merge same-name rows per kind: SUM(DISTINCT 1 << cat) works as a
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

        while (
          ancestorStack.length > 0 &&
          !isDomainAncestor(ancestorStack.at(-1)?.reverseName ?? '', row.rev)
        ) {
          ancestorStack.pop();
        }

        const effectiveBelowMask =
          row.below | (ancestorStack.at(-1)?.effectiveBelowMask ?? 0);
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
  return createEntryGenerator();
};
