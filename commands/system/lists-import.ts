#!/usr/bin/env node
// lists-import.ts — rebuild the store's lists table from gravity.db's
// adlist joined to the LIST_SOURCES catalog (roadmap 2b stage A task
// A3). No args is a dry run: each list's proposed category and its
// current Pi-hole groups print for review — nothing is written.
// `apply` replaces lists in one audited writeStore transaction (a
// full replace: the status columns reset until the next lists-update
// run). Shape mirrors own-domains-import.ts.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { readListsImport } from '../../core/pihole/lists-import.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { replaceListRows } from '../../core/store/db.ts';
import { writeStore } from '../../core/store/publish.ts';

const USAGE = 'usage: lists-import [apply]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length > 1 || (args.length === 1 && args[0] !== 'apply')) {
    throw new NxdError('usage', USAGE);
  }
  const apply = args[0] === 'apply';
  const r = await readListsImport(ctx);
  io.out.write(`lists: ${r.rows.length} rows\n`);
  for (const row of r.rows) {
    io.out.write(`  ${row.category} ${row.url} [${row.groups.join(', ')}]\n`);
  }
  io.out.write(
    `skipped: ${r.skipped.disabled + r.skipped.invalid} ` +
      `(disabled ${r.skipped.disabled}, invalid ${r.skipped.invalid})\n`,
  );
  io.out.write(`not in catalog: ${r.notInCatalog.length}\n`);
  for (const url of r.notInCatalog) {
    io.out.write(`  ${url}\n`);
  }
  io.out.write(`not in adlist: ${r.notInAdlist.length}\n`);
  for (const url of r.notInAdlist) {
    io.out.write(`  ${url}\n`);
  }
  if (!apply) {
    io.out.write(
      "dry run — nothing written; run 'lists-import apply' to write\n",
    );
    return 0;
  }
  await writeStore(
    ctx,
    (db) => {
      replaceListRows(
        db,
        r.rows.map((row) => ({ category: row.category, url: row.url })),
      );
      return undefined;
    },
    { audit: 'lists-import apply', files: [] },
  );
  io.out.write(`database: ${ctx.dataDb}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
