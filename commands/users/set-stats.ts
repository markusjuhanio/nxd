#!/usr/bin/env node
// set-stats.ts — turn the stats=false flag on/off for one user's rows
// (core/users/lifecycle.ts setUserStats); 'off' also drops the user's
// past stats rows.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { setUserStats } from '../../core/users/lifecycle.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: set-stats <user> on|off';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // usage checks come BEFORE the user resolves here (unlike the
  // del/rotate commands)
  const usrArg = args[0] ?? '';
  const mode = args[1] ?? '';
  if (usrArg === '' || mode === '') {
    throw new NxdError('usage', USAGE);
  }
  const usr = resolveStoreUser(ctx, usrArg);
  // the mode + existence checks (and their order) live in setUserStats
  await setUserStats(ctx, usr, mode);
  io.out.write(`stats for ${usr}: ${mode}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
