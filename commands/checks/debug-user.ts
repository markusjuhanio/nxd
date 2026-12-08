#!/usr/bin/env node
// debug-user.ts — log one user's DNS queries to RAM for a limited time.
// dnsdist writes /run/nxd-debug/<account>-<user>.log and deletes it
// when the time is up; off ends it now.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { setDebugMode } from '../../core/dnsdist/debug.ts';
import { formatLocalTime } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: debug-user <account> <user> [minutes|off]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  // minutes unset or empty → 15
  const minutes = args[2] || '15';
  if (acct === '' || user === '') {
    throw new NxdError('usage', USAGE);
  }
  const r = await setDebugMode(ctx, acct, user, minutes);
  if (r.expiresAt === null) {
    io.stdout.write(`debug off: ${r.user}, log deleted\n`);
  } else {
    io.stdout.write(
      `debug on: ${r.user} until ${formatLocalTime(r.expiresAt * 1000)} (view: debug-log ${acct} ${user})\n`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
