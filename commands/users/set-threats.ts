#!/usr/bin/env node
// set-threats.ts — turn threat-hit logging on/off for one user's rows
// (core/users/lifecycle.ts setUserThreatlog); 'off' also drops the user's
// past threat-log lines.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { userKey } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { setUserThreatlog } from '../../core/users/lifecycle.ts';

const USAGE = 'usage: set-threats <account> <user> on|off';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const mode = args[2] ?? '';
  if (acct === '' || user === '' || mode === '') {
    throw new NxdError('usage', USAGE);
  }

  const usr = userKey(acct, user);

  await setUserThreatlog(ctx, acct, user, mode);

  io.stdout.write(`threats for ${usr}: ${mode}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
