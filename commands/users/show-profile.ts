#!/usr/bin/env node
// show-profile.ts — prints one profile's install links and names from
// core/users/users.ts getProfile (secrets — keep local).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { MOBILECONFIG_FILE } from '../../core/pure/doh.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { getProfile, resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: show-profile <user> <profile>';

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  // the user resolves before the profile arg is checked, so an invalid
  // or ambiguous user fails first; getProfile resolves again for its
  // own callers
  const usr = resolveStoreUser(ctx, usrArg);
  const prof = args[1];
  if (!prof) {
    throw new NxdError('usage', USAGE);
  }

  const d = getProfile(ctx, usr, prof);

  io.out.write(`name:      ${d.user}/${d.profile}\n`);
  io.out.write(`DoH URL:   ${d.dohUrl}\n`);
  io.out.write(`DoT name:  ${d.dotName}\n`);
  io.out.write(
    `profile:   https://${d.domain}/${d.dlPath}/${MOBILECONFIG_FILE}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
