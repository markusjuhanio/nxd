#!/usr/bin/env node
// data-import.ts — import the Lua data files into the SQLite store and
// regenerate the dnsdist files (roadmap item 2 task a). No args is a
// dry run: the whole import → store → render pipeline runs on ':memory:'
// and only reports per-file verdicts — nothing is written. `apply`
// writes /var/lib/nxd/data.sqlite and replaces the changed .lua files.
// `republish` goes the other way — it regenerates the .lua files from
// the store (roadmap 2 b3-3, the lua-drift fix) and never parses them,
// so it works on a file whose text no longer imports; since A4 it also
// refreshes users.cdb in the bundle. Accounts come
// from the store itself, never from accounts.lua — the file is retired
// since roadmap 2 b2-2 and apply preserves store rows.
import { existsSync } from 'node:fs';

import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { appendDataAudit } from '../../core/store/audit.ts';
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
import {
  generatedTargets,
  publishStoreFiles,
  writeStore,
} from '../../core/store/publish.ts';
import { renderChecked, renderStoreFiles } from '../../core/store/render.ts';
import { publishUsersConfigCdb } from '../../core/system/bundle-build.ts';

const USAGE = 'usage: data-import [apply|republish]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (
    args.length > 1 ||
    (args.length === 1 && args[0] !== 'apply' && args[0] !== 'republish')
  ) {
    throw new NxdError('usage', USAGE);
  }
  // republish never reads the .lua files: the strict parsers require
  // '}' as the last line, and a drifted file must not block the fix —
  // branch before main's file reads below. Guard on the store existing:
  // openStore would create an empty db and publish empty files.
  if (args[0] === 'republish') {
    if (!existsSync(ctx.dataDb)) {
      throw new NxdError('not-found', `data store missing: ${ctx.dataDb}`);
    }
    const db = openStore(ctx.dataDb);
    try {
      // an existing-but-empty store (openStore created it, a write
      // never landed) would render three empty files — refuse when a
      // file still holds content the store cannot reproduce; a missing
      // file or one already holding the empty render loses nothing
      const rows = loadStoreRows(db);
      const allEmpty =
        rows.accounts.length === 0 &&
        rows.debug.length === 0 &&
        rows.limits.length === 0 &&
        rows.profiles.length === 0;
      if (
        allEmpty &&
        generatedTargets(ctx, renderStoreFiles(rows)).some((t) => {
          const cur = readIfExists(t.path);
          return cur !== null && cur !== t.text;
        })
      ) {
        throw new NxdError('invalid', `data store is empty: ${ctx.dataDb}`);
      }
      // audit before the publish — same order writeStore uses
      appendDataAudit(ctx, 'data-import republish');
      for (const s of await publishStoreFiles(ctx, db)) {
        io.out.write(`${s.file}: ${s.status}\n`);
      }
      // A4: republish skips writeStore, so the users.cdb + config.cdb
      // refresh the normal write path gets for free is explicit here
      const u = await publishUsersConfigCdb(ctx, db);
      io.out.write(`users.cdb: ${u.users} keys\n`);
      io.out.write(`config.cdb: ${u.config} keys\n`);
      io.out.write(
        `bundle: ${u.status === 'unchanged' ? 'unchanged' : `v${u.version}`}\n`,
      );
    } finally {
      db.close();
    }
    return 0;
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
