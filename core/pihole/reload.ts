// core/pihole/reload.ts — `pihole reloadlists >/dev/null`: stdout
// discarded, stderr inherited; a non-zero exit or signal throws
// ExecError like any other set -e command failure.
import type { ServerContext } from '../context.ts';

import { bin } from '../bin.ts';
import { run } from '../exec.ts';

export const reloadLists = async (ctx: ServerContext): Promise<void> => {
  await run([bin.pihole, 'reloadlists'], {
    runner: ctx.runner,
    stdout: 'ignore',
  });
};
