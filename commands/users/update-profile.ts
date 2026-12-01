#!/usr/bin/env node
// update-profile.ts — rebuild, sign and install the iOS DoH profile for
// one dnsdist profile (core/profiles/mobileconfig.ts updateProfile).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { updateProfile } from '../../core/profiles/mobileconfig.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { validName } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: update-profile <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }

  // full id or unique short form both work
  const usr = resolveStoreUser(ctx, usrArg);

  // the profile usage check comes after the user resolves
  const prof = args[1];
  if (!prof) {
    throw new NxdError('usage', USAGE);
  }
  // add-profile already enforces [a-z0-9]+ for every profile it
  // creates, so only a hand-typed name hits this check
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  const { enddate } = await updateProfile(ctx, usr, prof);
  for (const line of updatedProfileLines(prof, enddate)) {
    io.out.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
