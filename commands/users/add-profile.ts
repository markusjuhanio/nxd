#!/usr/bin/env node
// add-profile.ts — create one profile for a user: ECS slot, random DoH
// path + DoT SNI + download path, signed mobileconfig, Pi-hole client,
// own-domain links (core/profiles/lifecycle.ts addProfile).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addProfile } from '../../core/profiles/lifecycle.ts';
import { addedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: add-profile <user> [profile] [account]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // add-profile.sh:9-11 — ${1:?usage} then resolve_user; the profile and
  // account args resolve inside addProfile (it resolves again itself,
  // the command resolves first so a bad user fails before anything else)
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  // :13 — PROF=${2:-default}; acctArg '' means "derive" like a missing $3
  const added = await addProfile(
    ctx,
    r.user,
    args[1] || 'default',
    args[2] ?? '',
  );
  // :84-90 — all seven lines
  for (const line of addedProfileLines(added)) {
    io.out.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
