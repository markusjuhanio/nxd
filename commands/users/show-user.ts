#!/usr/bin/env node
// show-user.ts — prints one user's account, limits and profiles from
// core/users/users.ts getUser.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { formatQpsLimit } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { getUser } from '../../core/users/users.ts';

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  if (acct === '' || user === '') {
    throw new NxdError('usage', 'usage: show-user <account> <user>');
  }

  const d = getUser(ctx, acct, user);
  let out = `account: ${d.account} (shared limit: ${formatQpsLimit(d.accountLimit)})\n`;
  out += `user limit (per profile): ${formatQpsLimit(d.userLimit)}\n\n`;
  out += 'PROFILE\n';
  for (const p of d.profiles) {
    out += `${p.profile}\n`;
  }
  io.stdout.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
