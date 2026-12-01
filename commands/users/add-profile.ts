#!/usr/bin/env node
// add-profile.ts — create one profile for a user: random DoT
// SNI + download path, signed mobileconfig, probes
// (core/profiles/lifecycle.ts addProfile).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addProfile } from '../../core/profiles/lifecycle.ts';
import { addedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: add-profile <user> [profile] [account]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // a missing user arg is a usage error. The user resolves here first
  // so a bad user fails before anything else. The profile and account
  // args resolve inside addProfile.
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  const usr = resolveStoreUser(ctx, usrArg);
  // a missing or empty profile arg means 'default'; an empty account
  // arg uses the user's stored account — a new user must give one
  const added = await addProfile(ctx, usr, args[1] || 'default', args[2] ?? '');

  for (const line of addedProfileLines(added)) {
    io.out.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
