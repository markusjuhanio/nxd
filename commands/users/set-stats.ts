#!/usr/bin/env node
// set-stats.ts — turn the stats=false flag on/off for one user's rows
// (core/users/lifecycle.ts setUserStats); 'off' also drops the user's
// past stats rows.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { userKey } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { setUserStats } from '../../core/users/lifecycle.ts';

const USAGE = 'usage: set-stats <account> <user> on|off';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // all three args are required before anything else runs
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const mode = args[2] ?? '';
  if (acct === '' || user === '' || mode === '') {
    throw new NxdError('usage', USAGE);
  }

  const usr = userKey(acct, user);

  // the mode and existence checks, and their order, live in setUserStats
  await setUserStats(ctx, acct, user, mode);
  io.stdout.write(`stats for ${usr}: ${mode}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
