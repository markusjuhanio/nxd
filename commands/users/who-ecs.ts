#!/usr/bin/env node
// who-ecs.ts — owner of a virtual ECS address: prints the rows
// core/users/ecs.ts finds (<account> <user> <profile> <group>).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { findEcsOwners } from '../../core/users/ecs.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const address = args[0];
  if (!address) {
    throw new NxdError('usage', 'usage: who-ecs <ip>[/32]');
  }
  for (const o of await findEcsOwners(ctx, address)) {
    io.out.write(`${o.account} ${o.user} ${o.profile} ${o.group}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
