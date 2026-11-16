#!/usr/bin/env node
// trim-stats.ts — 90-day retention for the daily stats files (ports
// trim-stats.sh): per-profile rows are dropped, _all rows are kept.
import type { ServerContext } from '../../../core/runtime/context.ts';

import { trimStats } from '../../../core/dnsdist/stats.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = (ctx: ServerContext): number => {
  trimStats(ctx, ctx.nowMs ?? Date.now());
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
