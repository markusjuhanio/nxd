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
import type { ListCategory } from '../store/tables/lists.ts';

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

export type ParsedListLine =
  | { kind: number; name: string; status: 'rule' }
  | { status: 'blank' }
  | { status: 'skip' };

export const LIST_RULE_KIND_BELOW = 1;
const LIST_RULE_KIND_EXACT = 0;

const normalizeListName = (text: string): string | null => {
  const name = text.toLowerCase().replace(/\.$/, '');
  if (!isValidDomainName(name)) {
    return null;
  }
  return name;
};

// parse one list line into a tagged union: 'rule' with (name, kind), 'skip'
// for a skipped non-name line, or 'blank' for an empty line. an adblock
// `||name^` is "name and below"; a bare `name` and a hosts `ip name` pair are
// exact. `@@` exceptions, comment/header lines and text that is not a name
// are skipped. this is the single list-line parse rule (conventions Repo
// checklist); whitelist.ts reuses it for nxd-whitelist.
export const parseListLine = (rawLine: string): ParsedListLine => {
  const line = rawLine.trim();
  if (line === '') {
    return { status: 'blank' };
  }

  if (line.startsWith('||')) {
    const terminatorIndex = line.indexOf('^', 2);
    if (terminatorIndex === -1) {
      return { status: 'skip' };
    }
    const name = normalizeListName(line.slice(2, terminatorIndex));
    if (name === null) {
      return { status: 'skip' };
    }
    return { kind: LIST_RULE_KIND_BELOW, name, status: 'rule' };
  }

  if (
    line.startsWith('!') ||
    line.startsWith('#') ||
    line.startsWith('@@') ||
    line.startsWith('[') ||
    line.startsWith(';')
  ) {
    return { status: 'skip' };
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
    return { status: 'skip' };
  }
  return { kind: LIST_RULE_KIND_EXACT, name, status: 'rule' };
};

const loadListFileIntoSortTable = (
  insertName: ReturnType<DatabaseSync['prepare']>,
  listFilePath: string,
  category: ListCategory,
  stats: BlocklistStats,
): void => {
  const categoryBit = CATEGORY_BIT_POSITIONS.get(category);
  if (categoryBit === undefined) {
    throw new NxdError('invalid', `blocklist: unknown category ${category}`);
  }
  if (!existsSync(listFilePath)) {
    stats.missing++;
    return;
  }

  stats.files++;
  for (const rawLine of readFileSync(listFilePath, 'utf8').split('\n')) {
    const parsed = parseListLine(rawLine);
    if (parsed.status === 'blank') {
      continue;
    }
    if (parsed.status === 'skip') {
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
};

const populateSortDatabase = (
  sortDatabase: DatabaseSync,
  database: DatabaseSync,
  listsDir: string,
  stats: BlocklistStats,
): void => {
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
      loadListFileIntoSortTable(
        insertName,
        join(listsDir, buildListFileName(row.url)),
        row.category,
        stats,
      );
    }
    sortDatabase.exec('COMMIT');
  } catch (err) {
    sortDatabase.exec('ROLLBACK');
    throw err;
  }
};

// in reverseDomainLabels order, every ancestor of a name is a prefix of the
// name's own reverse name ('com.example' < 'com.example.x'), so sorting keeps
// a name's listed ancestors immediately before it.
const iterateMergedBlocklistEntries = function* iterateMergedBlocklistEntries(
  sortDatabase: DatabaseSync,
  stats: BlocklistStats,
): Generator<CdbEntry> {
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
      row.rev !== ancestor.reverseName &&
      !row.rev.startsWith(`${ancestor.reverseName}.`)
    ) {
      ancestorStack.pop();
      ancestor = ancestorStack.at(-1);
    }

    const effectiveBelowMask = row.below | (ancestor?.effectiveBelowMask ?? 0);
    ancestorStack.push({ effectiveBelowMask, reverseName: row.rev });

    stats.names++;
    yield {
      key: encodeDnsWireName(row.name),
      value: encodeBlocklistValue(row.exact, effectiveBelowMask),
    };
  }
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
    populateSortDatabase(sortDatabase, database, listsDir, stats);
    yield* iterateMergedBlocklistEntries(sortDatabase, stats);
  } finally {
    sortDatabase.close();
    rmSync(temporaryDirectory, { force: true, recursive: true });
  }
};
