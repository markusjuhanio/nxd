#!/usr/bin/env node
// add-user.ts — create a user (account + name) with its default and
// none profiles and optional rate limit (core/users/lifecycle.ts
// addUser). Only the first three add-profile lines of each profile
// print — the URLs stay hidden; a failed add stops the command.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addedProfileLines, limitLine } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { addUser } from '../../core/users/lifecycle.ts';

const USAGE = 'usage: add-user <id> [qps]  or  add-user <account> <name> [qps]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // missing first arg → usage; an arg containing '_' is the
  // <acct>_<name> form split at the FIRST underscore, else the
  // <account> <name> form; unset or empty qps → 50
  const arg0 = args[0] ?? '';
  if (arg0 === '') {
    throw new NxdError('usage', USAGE);
  }
  let acct: string;
  let name: string;
  let qps: string;
  if (arg0.includes('_')) {
    const i = arg0.indexOf('_');
    acct = arg0.slice(0, i);
    name = arg0.slice(i + 1);
    qps = args[1] || '50';
  } else {
    acct = arg0;
    name = args[1] ?? '';
    if (name === '') {
      throw new NxdError('usage', USAGE);
    }
    qps = args[2] || '50';
  }
  const res = await addUser(ctx, acct, name, qps);
  // only the first three lines of each profile print — the URL lines
  // stay hidden
  for (const p of res.added) {
    for (const line of addedProfileLines(p).slice(0, 3)) {
      io.out.write(`${line}\n`);
    }
  }
  // a rate-limit line prints when a limit was applied
  if (res.limit !== null) {
    io.out.write(`${limitLine(res.user, res.limit)}\n`);
  }
  io.out.write(`show links: show-profile ${res.user} default\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
