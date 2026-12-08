#!/usr/bin/env node
// trim-stats.ts — 90-day retention for the daily stats files:
// per-profile rows are dropped, _all rows are kept.
import type { ServerContext } from '../../core/runtime/context.ts';

import { trimStatsAndThreatLogs } from '../../core/dnsdist/stats.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { runJob } from '../../core/system/jobs.ts';

export const main = async (ctx: ServerContext): Promise<number> => {
  return runJob(ctx, 'trim-stats', () => {
    trimStatsAndThreatLogs(ctx, ctx.dependencies.nowMilliseconds ?? Date.now());
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
