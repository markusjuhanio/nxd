// core/system/safesearch.ts — hourly SafeSearch address refresh:
// resolves the kids engines' safe addresses via local unbound and
// rewrites the store's safesearch table only when the sorted addresses
// change, so data.log stays quiet; a failed lookup keeps the old rows.
// the write rides writeStore, so the new addresses reach config.cdb's
// `safe/<target>` keys in the same commit's bundle republish.
import { existsSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import {
  resolveSafeSearchAddresses,
  SAFE_SEARCH_TARGETS,
} from '../dnsdist/safesearch.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import {
  listSafesearchRows,
  replaceSafesearchRows,
} from '../store/tables/safesearch.ts';

// { changed } tells the command which line to print; a failed resolve
// throws NxdError — runMain prints the text to stderr and exits 1.
export const updateSafeSearchAddresses = async (
  context: ServerContext,
): Promise<{ changed: boolean }> => {
  // same guard as publishFullCdbBundle: a missing store would make
  // writeStore publish a bundle with a zero-key users.cdb
  if (!existsSync(context.dataDb)) {
    throw new NxdError('not-found', `data store missing: ${context.dataDb}`);
  }

  // resolve every target first — a failed lookup keeps the old rows
  const entries: [string, string[]][] = [];
  for (const target of SAFE_SEARCH_TARGETS) {
    const ips = await resolveSafeSearchAddresses(context, target);
    if (ips.length === 0) {
      throw new NxdError(
        'failed',
        `failed to resolve ${target}, keeping the old addresses`,
      );
    }
    entries.push([target, ips]);
  }

  const rows = entries.map(([target, ips]) => ({
    ips: ips.join(','),
    target,
  }));

  // identical addresses → keep the rows (no write, no audit line)
  const storedAddressByTarget = new Map(
    (readStore(context.dataDb, listSafesearchRows) ?? []).map((row) => [
      row.target,
      row.ips,
    ]),
  );
  const addressesUnchanged =
    storedAddressByTarget.size === rows.length &&
    rows.every((row) => storedAddressByTarget.get(row.target) === row.ips);
  if (addressesUnchanged) {
    return { changed: false };
  }

  await writeStore(
    context,
    (database) => {
      replaceSafesearchRows(database, rows);
    },
    { audit: 'safesearch-update' },
  );
  return { changed: true };
};
