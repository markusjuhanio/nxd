#!/usr/bin/env node
// show-profile.ts — prints one profile's install links, names and Pi-hole
// group from core/profiles/profiles.ts getProfile (secrets — keep local).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getProfile } from '../../core/profiles/profiles.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: show-profile <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  // show-profile.sh:9 — the profile arg is checked AFTER resolve_user, so
  // resolve here first (getProfile resolves again for its own callers)
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const prof = args[1];
  if (!prof) {
    throw new NxdError('usage', USAGE);
  }
  const d = await getProfile(ctx, r.user, prof);
  io.out.write(`name:      ${d.user}/${d.profile}\n`);
  io.out.write(`DoH URL:   https://${d.domain}${d.dohPath}\n`);
  io.out.write(`DoT name:  ${d.dotName}\n`);
  io.out.write(
    `profile:   https://${d.domain}/${d.dlPath}/nxd_doh.mobileconfig\n`,
  );
  io.out.write(`ECS:       ${d.ecs}\n`);
  io.out.write(`group:     ${d.group}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
