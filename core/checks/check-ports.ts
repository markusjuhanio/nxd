// check-ports.ts — UFW-blocked connections in the reporting window
// (ports check-ports.sh; exit code is the last grep's, like the pipeline).
// The pipeline itself lives in core/checks/ports.ts since S8 — check-all
// and check-details read the same list.
import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { droppedPorts } from './ports.ts';

export const checkPorts = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const r = await droppedPorts(ctx);
  io.out.write(r.stdout);
  return r.code;
};
