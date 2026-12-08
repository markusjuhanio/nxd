#!/usr/bin/env node
// check-ports.ts — dropped firewall connections in the reporting window.
// Exit 0 either way: a journalctl failure propagates
// through runMain as the child's own code — nonzero only means "the
// kernel log could not be read".
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { listDroppedFirewallLines } from '../../core/checks/ports.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  for (const line of await listDroppedFirewallLines(ctx)) {
    io.stdout.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
