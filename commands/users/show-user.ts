#!/usr/bin/env node
// show-user.ts — prints one user's account, limits and profiles from
// core/users/users.ts getUser (the Pi-hole group column is gone since
// C2-1).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { padRight, qpsText } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { getUser } from '../../core/users/users.ts';

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const arg = args[0];
  if (!arg) {
    throw new NxdError('usage', 'usage: show-user <user>');
  }
  const d = getUser(ctx, arg);
  let out = `account: ${d.account} (shared limit: ${qpsText(d.accountLimit)})\n`;
  out += `user limit (per profile): ${qpsText(d.userLimit)}\n\n`;
  out += `${padRight('PROFILE', 12)} ECS\n`;
  for (const p of d.profiles) {
    out += `${padRight(p.profile, 12)} ${p.ecs}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
