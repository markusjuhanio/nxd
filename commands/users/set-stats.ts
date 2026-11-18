#!/usr/bin/env node
// set-stats.ts — turn the stats=false flag on/off for one user's rows
// (core/users/lifecycle.ts setUserStats); 'off' also drops the user's
// past stats rows.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { setUserStats } from '../../core/users/lifecycle.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: set-stats <user> on|off';

export const main = (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // set-stats.sh:9-11 — ${1:?usage}; ${2:?usage}; resolve_user — usage
  // checks come BEFORE resolve here (unlike the del/rotate commands)
  const usrArg = args[0] ?? '';
  const mode = args[1] ?? '';
  if (usrArg === '' || mode === '') {
    throw new NxdError('usage', USAGE);
  }
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  // the mode + existence checks (and their order) live in setUserStats
  setUserStats(ctx, r.user, mode);
  io.out.write(`stats for ${r.user}: ${mode}\n`);
  return Promise.resolve(0);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
