#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

// check-ports.ts — UFW-blocked connections in the reporting window
// (ports check-ports.sh; exit code is the last grep's, like the pipeline).
// The pipeline itself lives in core/checks/ports.ts since S8 — check-all
// and check-details read the same list.
import { droppedPorts } from '../../../core/checks/ports.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const r = await droppedPorts(ctx);
  io.out.write(r.stdout);
  return r.code;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
