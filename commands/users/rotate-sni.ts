#!/usr/bin/env node
// rotate-sni.ts — replace one profile's DoH/DoT SNI with a new random
// name and re-render its mobileconfig: the SNI is the credential for
// both, so the profile must be installed again
// (core/profiles/lifecycle.ts rotateSni).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateSni } from '../../core/profiles/lifecycle.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: rotate-sni <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // a missing user arg is a usage error. The profile usage check
  // comes after the user resolves. The profile name is not validated.
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    throw new NxdError('usage', USAGE);
  }

  const usr = resolveStoreUser(ctx, usrArg);
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }

  // the re-render's two lines print through the onRendered hook,
  // before the rotated line below
  await rotateSni(ctx, usr, prof, (enddate) => {
    for (const line of updatedProfileLines(prof, enddate)) {
      io.out.write(`${line}\n`);
    }
  });

  io.out.write(`SNI rotated for ${usr}/${prof}. install the profile again.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
