#!/usr/bin/env node
// del-profile.ts — confirm, then delete one profile: users.lua row,
// mobileconfig dir + uuid state, Pi-hole client, stats rows, own-domain
// groups (core/profiles/lifecycle.ts deleteProfile).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { deleteProfile } from '../../core/profiles/lifecycle.ts';
import { validName } from '../../core/pure/validate.ts';
import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import {
  firstProfileRowLine,
  luaField,
  parseUsersLua,
  resolveUser,
} from '../../core/users/users.ts';

const USAGE = 'usage: del-profile <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // del-profile.sh:9-13 — ${1:?usage}; resolve_user; ${2:?usage} is
  // checked AFTER resolve_user; valid_name on the profile
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // :14-18 — the prompt carries the row's ECS, so the row check happens
  // here (deleteProfile re-checks for its API callers); it now fails on
  // stderr like every other error (was stdout in bash)
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  if (rowLine === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const ecs = luaField(rowLine, 'ecs');
  // :19-20 — 'eof' exits silently like bash `read` failing under set -e,
  // 'no' prints cancelled
  const ans = await confirm(io, `delete ${usr}/${prof} (ECS ${ecs})? (y/n) `);
  if (ans === 'eof') {
    return 1;
  }
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  await deleteProfile(ctx, usr, prof);
  io.out.write(`deleted ${usr}/${prof}.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
