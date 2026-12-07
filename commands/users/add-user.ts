#!/usr/bin/env node
// add-user.ts — create a user (account + name) with its default and
// none profiles and optional rate limit (core/users/lifecycle.ts
// addUser). Only the first three add-profile lines of each profile
// print — the URLs stay hidden; a failed add stops the command.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addedProfileLines, limitLine } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { addUser } from '../../core/users/lifecycle.ts';

const USAGE = 'usage: add-user <account> <name> [qps]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // account and name are separate args; an unset or empty qps means 50
  const acct = args[0] ?? '';
  const name = args[1] ?? '';
  if (acct === '' || name === '') {
    throw new NxdError('usage', USAGE);
  }
  const qps = args[2] || '50';

  const res = await addUser(ctx, acct, name, qps);

  for (const p of res.added) {
    for (const line of addedProfileLines(p).slice(0, 3)) {
      io.stdout.write(`${line}\n`);
    }
  }
  // a rate-limit line prints when a limit was applied
  if (res.limit !== null) {
    io.stdout.write(`${limitLine(res.user, res.limit)}\n`);
  }
  io.stdout.write(`show links: show-profile ${acct} ${name} default\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
