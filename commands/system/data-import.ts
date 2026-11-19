#!/usr/bin/env node
// data-import.ts — import the four Lua data files into the SQLite store
// and regenerate the dnsdist files (roadmap item 2 task a). No args is a
// dry run: the whole import → store → render pipeline runs on ':memory:'
// and only reports per-file verdicts — nothing is written. `apply`
// writes /var/lib/nxd/data.sqlite and replaces the changed .lua files.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import {
  loadStoreRows,
  openStore,
  replaceStoreRows,
  withStore,
} from '../../core/store/db.ts';
import {
  parseAccountRows,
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
    accounts: readIfExists(ctx.accountsLua),
    debug: readIfExists(ctx.debugLua),
    limits: readIfExists(ctx.limitsLua),
    users: readIfExists(ctx.usersLua),
  };
  const rows = {
    accounts: parseAccountRows(texts.accounts),
    debug: parseDebugRows(texts.debug),
    limits: parseLimitRows(texts.limits),
    profiles: parseProfileRows(texts.users),
  };
  io.out.write(`accounts.lua: ${rows.accounts.length} rows\n`);
  if (!apply) {
    const db = openStore(':memory:');
    try {
      const rendered = await withStore(db, (d) => {
        replaceStoreRows(d, rows);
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
  // publish used to run inside the transaction)
  const { published } = await writeStore(
    ctx,
    (d) => {
      replaceStoreRows(d, rows);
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
