import { existsSync } from 'node:fs';

// core/system/safesearch.ts — hourly SafeSearch address refresh (ports
// safesearch-update.sh): resolves the kids engines' safe addresses via
// local unbound and rewrites the store's safesearch table only when
// the sorted addresses change, so data.log stays quiet; a failed
// lookup keeps the old rows. The write rides writeStore, so the new
// addresses reach config.cdb's `safe/<target>` keys in the same
// commit's bundle republish (roadmap 4d D2 — the safesearch.lua file
// and its render/parse pair are gone).
import type { ServerContext } from '../runtime/context.ts';

import { resolveSafeSearchIps, SAFE_TARGETS } from '../dnsdist/safesearch.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  listSafesearchRows,
  readStore,
  replaceSafesearchRows,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';

// { changed } tells the command which line to print; a failed resolve
// throws NxdError — runMain prints the text to stderr and exits 1.
export const safesearchUpdate = async (
  ctx: ServerContext,
): Promise<{ changed: boolean }> => {
  // bundleBuild's guard shape: without it writeStore's openStore would
  // create an empty database and publish a bundle with a zero-key
  // users.cdb.
  if (!existsSync(ctx.dataDb)) {
    throw new NxdError('not-found', `data store missing: ${ctx.dataDb}`);
  }
  const entries: [string, string[]][] = [];
  for (const target of SAFE_TARGETS) {
    const ips = await resolveSafeSearchIps(ctx, target);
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
  // safesearch-update.sh:23-26 — cmp -s: identical addresses → keep
  // the rows (no write, no audit line)
  const stored = new Map(
    (readStore(ctx.dataDb, listSafesearchRows) ?? []).map((r) => [
      r.target,
      r.ips,
    ]),
  );
  const same =
    stored.size === rows.length &&
    rows.every((r) => stored.get(r.target) === r.ips);
  if (same) {
    return { changed: false };
  }
  await writeStore(
    ctx,
    (db) => {
      replaceSafesearchRows(db, rows);
    },
    { audit: 'safesearch-update' },
  );
  return { changed: true };
};
