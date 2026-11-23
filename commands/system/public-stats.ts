#!/usr/bin/env node
// public-stats.ts — service totals (_all) for the public page, every
// minute (logic in core/system/status-stats.ts): silent on success.
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { publicStats } from '../../core/system/status-stats.ts';

export const main = (ctx: ServerContext): number => {
  publicStats(ctx);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
