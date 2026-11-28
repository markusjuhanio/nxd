#!/usr/bin/env node
// block-entries.ts — manage block_entries: the expiring threat blocks
// the blocklist generator emits (roadmap 6d-1; renamed from
// scam-entries 2026-11-28 for generic reuse). Root-only; add/remove
// rebuild blocklist.cdb immediately. Entries never print secrets —
// hosts and dates only.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  BLOCK_ENTRY_DEFAULT_DAYS,
  blockEntryAdd,
  blockEntryList,
  blockEntryRemove,
} from '../../core/lists/entries.ts';
import { localYmd } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE =
  'usage: block-entries [add <domain> [brand-key] [days] | remove <domain>]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length === 0) {
    const rows = blockEntryList(ctx);
    io.out.write('block-entries\n');
    if (rows.length === 0) {
      io.out.write('  -\n');
      return 0;
    }
    for (const row of rows) {
      io.out.write(
        `  ${row.host} · ${row.brandKey === '' ? '-' : row.brandKey} · ` +
          `${row.state} · expires ${localYmd(row.expiresMs)} · ` +
          `${row.source}\n`,
      );
    }
    return 0;
  }
  if (args[0] === 'add' && args.length >= 2 && args.length <= 4) {
    const brandKey = args[2] ?? '';
    const days = args.length > 3 ? Number(args[3]) : BLOCK_ENTRY_DEFAULT_DAYS;
    const result = await blockEntryAdd(ctx, args[1], brandKey, days);
    io.out.write(
      `${result.existed ? 'updated' : 'added'} ${result.row.host} · ` +
        `expires ${localYmd(result.row.expiresMs)}\n`,
    );
    return 0;
  }
  if (args[0] === 'remove' && args.length === 2) {
    const host = await blockEntryRemove(ctx, args[1]);
    io.out.write(`removed ${host}\n`);
    return 0;
  }
  throw new NxdError('usage', USAGE);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
