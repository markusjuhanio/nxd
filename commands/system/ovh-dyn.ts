#!/usr/bin/env node
// ovh-dyn.ts — 5-minute DynHost updater; command logic lives in
// core/system/dyndns.ts
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { updateDynHost } from '../../core/system/dyndns.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  const resText = await updateDynHost(ctx);
  // the ok line prints only on a tty; cron
  // has none and stays silent
  if (io.stdoutIsTerminal === true) {
    io.stdout.write(`ovh dynhost ok: ${resText}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
