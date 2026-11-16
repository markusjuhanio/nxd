#!/usr/bin/env node
// safesearch-update.ts — hourly SafeSearch address refresh (ports
// safesearch-update.sh): resolves the kids engines' safe addresses via
// local unbound and atomically replaces data/safesearch.lua only when the
// sorted addresses change, so file-check stays quiet; a failed lookup
// keeps the old file.
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  renderSafeSearchLua,
  resolveSafeSearchIps,
  SAFE_TARGETS,
} from '../../../core/dnsdist/safesearch.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { atomicWrite, readIfExists } from '../../../core/runtime/fsx.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const entries: [string, string[]][] = [];
  for (const target of SAFE_TARGETS) {
    const ips = await resolveSafeSearchIps(ctx, target);
    if (ips.length === 0) {
      io.out.write(`failed to resolve ${target}, keeping the old file\n`);
      return 1;
    }
    entries.push([target, ips]);
  }
  const content = renderSafeSearchLua(entries);
  // safesearch-update.sh:23-26 — cmp -s: identical content → keep the file
  if (readIfExists(ctx.safesearchLua) === content) {
    io.out.write('no change\n');
    return 0;
  }
  // safesearch-update.sh:28-30 — chmod 644 + mv (atomicWrite: tmp+rename)
  atomicWrite(ctx.safesearchLua, content, 0o644);
  io.out.write(`wrote ${ctx.safesearchLua}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
