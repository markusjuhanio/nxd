#!/usr/bin/env node
// data-import.ts — import the Lua data files into the SQLite store and
// regenerate the dnsdist files (roadmap item 2 task a). No args is a
// dry run: the whole import → store → render pipeline runs on ':memory:'
// and only reports per-file verdicts — nothing is written. `apply`
// writes /var/lib/nxd/data.sqlite and replaces the changed .lua files.
// Accounts come from the store itself, never from accounts.lua — the
// file is retired since roadmap 2 b2-2 and apply preserves store rows.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import {
  listAccountRows,
  loadStoreRows,
  openStore,
  readStore,
  replaceStoreRows,
  withStore,
} from '../../core/store/db.ts';
import {
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from '../../core/store/import.ts';
import { writeStore } from '../../core/store/publish.ts';
import { renderChecked } from '../../core/store/render.ts';

const USAGE = 'usage: data-import [apply]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length > 1 || (args.length === 1 && args[0] !== 'apply')) {
    throw new NxdError('usage', USAGE);
  }
  const apply = args[0] === 'apply';
  const texts = {
    debug: readIfExists(ctx.debugLua),
    limits: readIfExists(ctx.limitsLua),
    users: readIfExists(ctx.usersLua),
  };
  const fileRows = {
    debug: parseDebugRows(texts.debug),
    limits: parseLimitRows(texts.limits),
    profiles: parseProfileRows(texts.users),
  };
  // accounts: the store's own rows — a missing store imports as an
  // empty set, like a missing accounts.lua used to
  const acctRows = readStore(ctx.dataDb, listAccountRows) ?? [];
  io.out.write(`accounts: ${acctRows.length} rows (from store)\n`);
  if (!apply) {
    const db = openStore(':memory:');
    try {
      const rendered = await withStore(db, (d) => {
        replaceStoreRows(d, { ...fileRows, accounts: acctRows });
        return renderChecked(loadStoreRows(d));
      });
      const verdicts: [string, string | null, string][] = [
        ['users.lua', texts.users, rendered.usersLua],
        ['limits.lua', texts.limits, rendered.limitsLua],
        ['debug.lua', texts.debug, rendered.debugLua],
      ];
      for (const [name, existing, text] of verdicts) {
        io.out.write(
          `${name}: ${existing === text ? 'identical' : 'different'}\n`,
        );
      }
      io.out.write(
        "dry run — nothing written; run 'data-import apply' to write\n",
      );
    } finally {
      db.close();
    }
    return 0;
  }
  // apply: one audited writeStore — the row swap commits, the audit
  // line lands, then all three files publish (after commit now; the
  // publish used to run inside the transaction). accounts re-read inside
  // the transaction so replaceStoreRows' delete-then-reinsert keeps the
  // current rows atomically.
  const { published } = await writeStore(
    ctx,
    (d) => {
      replaceStoreRows(d, { ...fileRows, accounts: listAccountRows(d) });
      return undefined;
    },
    { audit: 'data-import apply' },
  );
  for (const s of published) {
    io.out.write(`${s.file}: ${s.status}\n`);
  }
  io.out.write(`database: ${ctx.dataDb}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
