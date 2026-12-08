#!/usr/bin/env node
// scan-worker.ts — process at most one queued private scan every minute.
// Silent on success; scan errors are queue data, while queue infrastructure
// errors still fail the cron job through runJob.
import type { ServerContext } from '../../core/runtime/context.ts';

import { expireScanEntries } from '../../core/lists/entries.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { queueScanRevalidations } from '../../core/scamwatch/submit.ts';
import { processScanQueue } from '../../core/scamwatch/worker.ts';
import { runJob } from '../../core/system/jobs.ts';

export const main = async (ctx: ServerContext): Promise<number> => {
  return runJob(ctx, 'scan-worker', async () => {
    await expireScanEntries(ctx);
    queueScanRevalidations(ctx);
    await processScanQueue(ctx);
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
