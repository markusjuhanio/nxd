// core/lists/blocklist.ts — builds the blocklist.cdb records from the
// downloaded lists. Every row of the lists table contributes its file
// ctx.listsDir/listFileName(url). A missing file only counts in the
// stats: a persistently failing list contributes its last good file
// (or none), and the `lists` check row already flags it.
//
// Lines are normalized (lowercase, no trailing dot) and classified:
// an adblock `||name^` covers the name and everything below it; a
// bare name and a hosts `ip name` pair cover the exact name only.
// Names are validated like the fetcher's countListNames, then sorted
// on disk in a temporary SQLite table and merged: rows for the same
// name OR together into one record's two category masks. A listed
// child's "and below" mask carries every listed ancestor's mask too,
// because dnsdist's first match is the most specific listed name —
// the child must answer for the ancestors above it. Records stream
// out as they merge; the temporary database lives only for the
// iteration.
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
import { listFileName } from './sources.ts';

export interface BlocklistStats {
  files: number; // list files read
  missing: number; // list rows without a downloaded file
  names: number; // emitted records (unique merged names)
  skipped: number; // non-empty lines that were not names
}

export const KIND_BELOW = 1;
const KIND_EXACT = 0;

const normName = (s: string): string | null => {
  const name = s.toLowerCase().replace(/\.$/, '');
  return isValidDomainName(name) ? name : null;
};

// Parses one list line into a (name, kind) pair or a skip: an adblock
// `||name^` is "name and below", a bare `name` and a hosts `ip name`
// pair are exact, and `@@` exceptions, comment/header lines and junk
// that is not a name are skipped. Returns undefined for blank lines
// (not counted). This is the single list-line parse rule
// (conventions Repo checklist) — core/lists/whitelist.ts reuses it
// for nxd-whitelist.
export const parseListLine = (
  raw: string,
): { kind: number; name: string } | null | undefined => {
  const line = raw.trim();
  if (line === '') {
    return undefined;
  }

  if (line.startsWith('||')) {
    const end = line.indexOf('^', 2);
    const name = end === -1 ? null : normName(line.slice(2, end));
    return name === null ? null : { kind: KIND_BELOW, name };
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

  const f = line.split(/\s+/);
  const cand =
    /^[0-9a-fA-F.:]+$/.test(f[0] ?? '') && f.length > 1
      ? (f[1] ?? '')
      : (f[0] ?? '');
  const name = normName(cand);
  return name === null ? null : { kind: KIND_EXACT, name };
};

// In reverseDomainLabels order every ancestor of a name is a prefix of the name's
// own rev ('com.example' < 'com.example.x'), so the sort keeps a
// name's listed ancestors right before it.
const isAncestor = (ancRev: string, rev: string): boolean =>
  rev === ancRev || rev.startsWith(`${ancRev}.`);

// The streaming generator: parses every list into the temporary sort
// table, then emits one record per unique name in parent-first order.
// The ancestor stack carries the effective "and below" masks, so a
// listed child inherits them transitively. Active unexpired
// scan_entries rows join the same table as threat-category "and
// below" records — the merge, dedup and ancestor logic treats them
// like a list line.
export const blocklistEntries = (
  db: DatabaseSync,
  listsDir: string,
  stats: BlocklistStats,
  nowMs: number,
): Iterable<CdbEntry> => {
  const gen = function* (): Generator<CdbEntry> {
    const tmp = mkdtempSync(join(tmpdir(), 'nxd-blocklist-'));
    const sdb = new DatabaseSync(join(tmp, 'sort.sqlite'));
    try {
      sdb.exec(
        'CREATE TABLE names (' +
          'name TEXT NOT NULL, rev TEXT NOT NULL, ' +
          'cat INTEGER NOT NULL, kind INTEGER NOT NULL)',
      );
      const ins = sdb.prepare(
        'INSERT INTO names (name, rev, cat, kind) VALUES (?, ?, ?, ?)',
      );
      sdb.exec('BEGIN');
      try {
        for (const row of listListSourceRows(db)) {
          const bit = CATEGORY_BIT_POSITIONS.get(row.category);
          if (bit === undefined) {
            throw new NxdError(
              'invalid',
              `blocklist: unknown category ${row.category}`,
            );
          }

          const file = join(listsDir, listFileName(row.url));
          if (!existsSync(file)) {
            stats.missing++;
            continue;
          }

          stats.files++;
          for (const raw of readFileSync(file, 'utf8').split('\n')) {
            const parsed = parseListLine(raw);
            if (parsed === undefined) {
              continue;
            }
            if (parsed === null) {
              stats.skipped++;
              continue;
            }
            ins.run(
              parsed.name,
              reverseDomainLabels(parsed.name),
              bit,
              parsed.kind,
            );
          }
        }

        const threatBit = CATEGORY_BIT_POSITIONS.get('threat');
        if (threatBit === undefined) {
          throw new NxdError('invalid', 'blocklist: unknown category threat');
        }

        for (const row of listActiveScanEntryRows(db, nowMs)) {
          const name = normName(row.host);
          if (name === null) {
            stats.skipped++;
            continue;
          }
          ins.run(name, reverseDomainLabels(name), threatBit, KIND_BELOW);
        }

        sdb.exec('COMMIT');
      } catch (err) {
        sdb.exec('ROLLBACK');
        throw err;
      }
      // merge same-name rows per kind: SUM(DISTINCT 1 << cat) works
      // as a bitwise OR — each category bit lands exactly once
      const sel = sdb.prepare(
        'SELECT name, rev, ' +
          'COALESCE(SUM(DISTINCT CASE WHEN kind = 0 THEN 1 << cat END), 0) AS exact, ' +
          'COALESCE(SUM(DISTINCT CASE WHEN kind = 1 THEN 1 << cat END), 0) AS below ' +
          'FROM names GROUP BY name ORDER BY rev',
      );

      const stack: { below: number; rev: string }[] = [];
      for (const row of sel.iterate()) {
        const r = row as {
          below: number;
          exact: number;
          name: string;
          rev: string;
        };

        while (
          stack.length > 0 &&
          !isAncestor(stack.at(-1)?.rev ?? '', r.rev)
        ) {
          stack.pop();
        }

        const below = r.below | (stack.at(-1)?.below ?? 0);
        stack.push({ below, rev: r.rev });

        stats.names++;
        yield {
          key: encodeDnsWireName(r.name),
          value: encodeBlocklistValue(r.exact, below),
        };
      }
    } finally {
      sdb.close();
      rmSync(tmp, { force: true, recursive: true });
    }
  };
  return gen();
};
