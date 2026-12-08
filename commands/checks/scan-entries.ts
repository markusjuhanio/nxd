#!/usr/bin/env node
// scan-entries.ts — manage scan_entries: the expiring threat blocks
// the blocklist generator emits. Root-only; add/remove rebuild
// blocklist.cdb immediately. Entries never print secrets — hosts and
// dates only.
import { existsSync } from 'node:fs';

import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  addScanEntry,
  listScanEntries,
  removeScanEntry,
  SCAN_ENTRY_DEFAULT_DAYS,
} from '../../core/lists/entries.ts';
import { formatLocalDate, stringOrDash } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  markScanReviewed,
  scanQueueDbPath,
} from '../../core/scamwatch/queue.ts';

const USAGE =
  'usage: scan-entries [add <domain> [brand-key] [days] | remove <domain>]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  if (args.length === 0) {
    const rows = listScanEntries(ctx);
    io.stdout.write('scan-entries\n');
    if (rows.length === 0) {
      io.stdout.write('  -\n');
      return 0;
    }
    for (const row of rows) {
      io.stdout.write(
        `  ${row.host} · ${stringOrDash(row.brandKey)} · ` +
          `${row.state} · expires ${formatLocalDate(row.expiresMs)} · ` +
          `${row.source}\n`,
      );
    }
    return 0;
  }

  if (args[0] === 'add' && args.length >= 2 && args.length <= 4) {
    const brandKey = args[2] ?? '';
    const days = args.length > 3 ? Number(args[3]) : SCAN_ENTRY_DEFAULT_DAYS;
    const result = await addScanEntry(ctx, args[1], brandKey, days);
    // a manual block is the owner's own verdict — clear the scan's
    // review mark; existsSync keeps `add` from creating queue.sqlite
    if (existsSync(scanQueueDbPath(ctx))) {
      markScanReviewed(ctx, result.row.host);
    }
    io.stdout.write(
      `${result.existed ? 'updated' : 'added'} ${result.row.host} · ` +
        `expires ${formatLocalDate(result.row.expiresMs)}\n`,
    );
    return 0;
  }

  if (args[0] === 'remove' && args.length === 2) {
    const host = await removeScanEntry(ctx, args[1]);
    io.stdout.write(`removed ${host}\n`);
    return 0;
  }
  throw new NxdError('usage', USAGE);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
