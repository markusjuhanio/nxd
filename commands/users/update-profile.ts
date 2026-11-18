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
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: update-profile <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // update-profile.sh:9 — ${1:?…} usage check comes first
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  // update-profile.sh:10-11 — resolve_user <arg> (full id or unique short)
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  // update-profile.sh:12 — ${2:?…} is checked AFTER resolve_user
  const prof = args[1];
  if (!prof) {
    throw new NxdError('usage', USAGE);
  }
  // PROF fed the grep pattern, the state-file path and the signed XML
  // unchecked in bash; add-profile.sh:16 already enforces [a-z0-9]+ for
  // every real profile, so only hand-invocations change behavior.
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  const { enddate } = await updateProfile(ctx, r.user, prof);
  // update-profile.sh:82-83
  for (const line of updatedProfileLines(prof, enddate)) {
    io.out.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
