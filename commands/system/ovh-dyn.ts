#!/usr/bin/env node
// ovh-dyn.ts — 5-minute DynHost updater; command logic lives in
// core/system/ovh-dyn.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { updateDynHost } from '../../core/system/ovh-dyn.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const resText = await updateDynHost(ctx);
  // ovh-dyn.sh:20-21 — the ok line prints only on a tty ([ -t 1 ]; cron
  // has none and stays silent)
  if (io.tty === true) {
    io.out.write(`ovh dynhost ok: ${resText}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
