#!/usr/bin/env node
// safesearch-update.ts — hourly SafeSearch address refresh; command logic
// lives in core/system/safesearch.ts
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { runJob } from '../../core/system/jobs.ts';
import { updateSafeSearchAddresses } from '../../core/system/safesearch.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  return runJob(ctx, 'safesearch-update', async () => {
    const r = await updateSafeSearchAddresses(ctx);
    io.stdout.write(r.changed ? 'updated\n' : 'no change\n');
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
