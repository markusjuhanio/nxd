#!/usr/bin/env node
// public-stats.ts — service totals (_all) for the public page, every
// minute (logic in core/system/status-stats.ts): silent on success.
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { runJob } from '../../core/system/jobs.ts';
import { writePublicStats } from '../../core/system/status-stats.ts';

export const main = async (ctx: ServerContext): Promise<number> => {
  return runJob(ctx, 'public-stats', () => {
    writePublicStats(ctx);
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
