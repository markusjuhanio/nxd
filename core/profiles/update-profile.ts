// update-profile.ts — builds, signs and installs the iOS DoH profile for
// one dnsdist profile (ports update-profile.sh): arg order, resolve_user
// and the users.lua row lookup stay bash-identical; the render/sign/
// install flow lives in core/profiles/mobileconfig.ts.
import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { validName } from '../pure/validate.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../users/users.ts';
import { updateProfile } from './mobileconfig.ts';

const USAGE = 'usage: update-profile <user> <profile>';

export const updateProfileCmd = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // update-profile.sh:9 — ${1:?…} usage check comes first
  const usrArg = args[0];
  if (!usrArg) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // update-profile.sh:10-11 — resolve_user <arg> (full id or unique short)
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  // update-profile.sh:12 — ${2:?…} is checked AFTER resolve_user
  const prof = args[1];
  if (!prof) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // NEW vs bash: PROF fed the grep pattern, the state-file path and the
  // signed XML unchecked; add-profile.sh:16 already enforces [a-z0-9]+
  // for every real profile, so only hand-invocations change behavior.
  if (!validName(prof)) {
    io.err.write(`invalid name: ${prof}\n`);
    return 1;
  }
  return updateProfile(ctx, r.user, prof, io);
};
