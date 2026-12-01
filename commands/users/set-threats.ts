#!/usr/bin/env node
// set-threats.ts — turn threat-hit logging on/off for one user's rows
// (core/users/lifecycle.ts setUserThreatlog); 'off' also drops the user's
// past threat-log lines.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { setUserThreatlog } from '../../core/users/lifecycle.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: set-threats <user> on|off';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usrArg = args[0] ?? '';
  const mode = args[1] ?? '';
  if (usrArg === '' || mode === '') {
    throw new NxdError('usage', USAGE);
  }

  const usr = resolveStoreUser(ctx, usrArg);

  await setUserThreatlog(ctx, usr, mode);

  io.out.write(`threats for ${usr}: ${mode}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
