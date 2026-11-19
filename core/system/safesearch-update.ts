// safesearch-update.ts — hourly SafeSearch address refresh (ports
// safesearch-update.sh): resolves the kids engines' safe addresses via
// local unbound and atomically replaces data/safesearch.lua only when the
// sorted addresses change, so file-check stays quiet; a failed lookup
// keeps the old file.
import type { ServerContext } from '../runtime/context.ts';

import {
  renderSafeSearchLua,
  resolveSafeSearchIps,
  SAFE_TARGETS,
} from '../dnsdist/safesearch.ts';
import { NxdError } from '../runtime/errors.ts';
import { atomicWrite, readIfExists } from '../runtime/fsx.ts';

// { changed } tells the command which line to print; a failed resolve
// throws NxdError — runMain prints the text to stderr and exits 1.
export const safesearchUpdate = async (
  ctx: ServerContext,
): Promise<{ changed: boolean }> => {
  const entries: [string, string[]][] = [];
  for (const target of SAFE_TARGETS) {
    const ips = await resolveSafeSearchIps(ctx, target);
    if (ips.length === 0) {
      throw new NxdError(
        'failed',
        `failed to resolve ${target}, keeping the old file`,
      );
    }
    entries.push([target, ips]);
  }
  const content = renderSafeSearchLua(entries);
  // safesearch-update.sh:23-26 — cmp -s: identical content → keep the file
  if (readIfExists(ctx.safesearchLua) === content) {
    return { changed: false };
  }
  // safesearch-update.sh:28-30 — chmod 644 + mv (atomicWrite: tmp+rename)
  atomicWrite(ctx.safesearchLua, content, 0o644);
  return { changed: true };
};
