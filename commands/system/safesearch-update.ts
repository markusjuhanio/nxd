#!/usr/bin/env node
// safesearch-update.ts — hourly SafeSearch address refresh; command logic
// lives in core/system/safesearch-update.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { safesearchUpdate } from '../../core/system/safesearch-update.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const r = await safesearchUpdate(ctx);
  io.out.write(r.changed ? `wrote ${ctx.safesearchLua}\n` : 'no change\n');
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
