#!/usr/bin/env node
// show-user.ts — prints one user's account, limits, profiles and Pi-hole
// groups from core/users/users.ts getUser.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { padRight, qpsText } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { getUser } from '../../core/users/users.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const arg = args[0];
  if (!arg) {
    throw new NxdError('usage', 'usage: show-user <user>');
  }
  const d = await getUser(ctx, arg);
  let out = `account: ${d.account} (shared limit: ${qpsText(d.accountLimit)})\n`;
  out += `user limit (per profile): ${qpsText(d.userLimit)}\n\n`;
  out += `${padRight('PROFILE', 12)} ${padRight('ECS', 16)} PIHOLE-GROUP\n`;
  for (const p of d.profiles) {
    out += `${padRight(p.profile, 12)} ${padRight(p.ecs, 16)} ${p.group}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
