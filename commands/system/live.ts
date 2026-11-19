#!/usr/bin/env node
// live.ts — command logic lives in core/system/live.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { liveEvents } from '../../core/system/live.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // live.sh:4-5 — [0-9]+ >= 5 or the usage line (bash echo → stdout)
  const iv = args.length === 0 || args[0] === '' ? '30' : args[0];
  if (!/^[0-9]+$/.test(iv) || Number(iv) < 5) {
    io.out.write('usage: live [seconds, min 5]\n');
    return 1;
  }
  await liveEvents(ctx, iv, (line) => io.out.write(`${line}\n`));
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
