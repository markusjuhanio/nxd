#!/usr/bin/env node
// safesearch-update.ts — hourly SafeSearch address refresh; command logic
// lives in core/system/safesearch.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { runJob } from '../../core/system/jobs.ts';
import { safesearchUpdate } from '../../core/system/safesearch.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  return runJob(ctx, 'safesearch-update', async () => {
    const r = await safesearchUpdate(ctx);
    io.out.write(r.changed ? `wrote ${ctx.safesearchLua}\n` : 'no change\n');
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
