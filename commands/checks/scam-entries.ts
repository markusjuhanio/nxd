#!/usr/bin/env node
// scam-entries.ts — manage scam_entries: the expiring threat blocks the
// blocklist generator emits (roadmap 6d-1). Root-only; add/remove
// rebuild blocklist.cdb immediately. Entries never print secrets —
// hosts and dates only.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { localYmd } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  SCAM_ENTRY_DEFAULT_DAYS,
  scamEntryAdd,
  scamEntryList,
  scamEntryRemove,
} from '../../core/scamwatch/entries.ts';

const USAGE =
  'usage: scam-entries [add <domain> [brand-key] [days] | remove <domain>]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length === 0) {
    const rows = scamEntryList(ctx);
    io.out.write('scam-entries\n');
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
    const days = args.length > 3 ? Number(args[3]) : SCAM_ENTRY_DEFAULT_DAYS;
    const result = await scamEntryAdd(ctx, args[1], brandKey, days);
    io.out.write(
      `${result.existed ? 'updated' : 'added'} ${result.row.host} · ` +
        `expires ${localYmd(result.row.expiresMs)}\n`,
    );
    return 0;
  }
  if (args[0] === 'remove' && args.length === 2) {
    const host = await scamEntryRemove(ctx, args[1]);
    io.out.write(`removed ${host}\n`);
    return 0;
  }
  throw new NxdError('usage', USAGE);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
