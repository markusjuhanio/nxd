#!/usr/bin/env node
// check-ports.ts — dropped firewall connections in the reporting window.
// Exit 0 either way (decision Q7): a journalctl failure propagates
// through runMain as the child's own code — nonzero only means "the
// kernel log could not be read".
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { droppedPorts } from '../../core/checks/ports.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  for (const line of await droppedPorts(ctx)) {
    io.out.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
