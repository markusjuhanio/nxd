#!/usr/bin/env node
// live.ts — command logic lives in core/system/live.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { liveEvents } from '../../core/system/live.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  await liveEvents(ctx, (line) => io.out.write(`${line}\n`));
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
