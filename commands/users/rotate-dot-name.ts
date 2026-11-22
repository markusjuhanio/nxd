#!/usr/bin/env node
// rotate-dot-name.ts — replace one profile's DoT SNI with a new random
// name and re-render its mobileconfig: the SNI is the DoH credential
// since roadmap 4f, so the profile must be installed again
// (core/profiles/lifecycle.ts rotateDotName).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateDotName } from '../../core/profiles/lifecycle.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

const USAGE = 'usage: rotate-dot-name <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // rotate-dot-name.sh:9-13 — ${1:?usage}; resolve_user; ${2:?usage} is
  // checked AFTER resolve_user (no profile-name validation in bash)
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    throw new NxdError('usage', USAGE);
  }
  const usr = resolveStoreUser(ctx, usrArg);
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }
  // the re-render's two lines print via the onRendered hook, before
  // the rotated line below
  await rotateDotName(ctx, usr, prof, (enddate) => {
    for (const line of updatedProfileLines(prof, enddate)) {
      io.out.write(`${line}\n`);
    }
  });
  io.out.write(
    `DoT name rotated for ${usr}/${prof}. install the profile again.\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
