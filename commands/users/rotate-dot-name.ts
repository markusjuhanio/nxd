#!/usr/bin/env node
// rotate-dot-name.ts — replace one profile's DoT SNI with a new random
// name (core/profiles/lifecycle.ts rotateDotName). No mobileconfig
// re-render: the DoT name is not in the profile.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateDotName } from '../../core/profiles/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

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
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }
  await rotateDotName(ctx, usr, prof);
  io.out.write(
    `DoT name rotated for ${usr}/${prof}. show it with: show-profile ${usr} ${prof}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
