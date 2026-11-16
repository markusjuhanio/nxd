#!/usr/bin/env node
// update-all-profiles.ts — re-signs the profile of every user/profile row
// in users.lua (ports update-all-profiles.sh): the bash grep+sed+read
// pair extraction becomes userProfilePairs, and each pair runs the
// update-profile entry in-process (bash spawned the .sh per row; no
// set -e, so a failure only shows in output and the exit status is the
// LAST profile's).
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { userProfilePairs } from '../../../core/users/users.ts';
import { main as updateProfileMain } from './update-profile.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const text = readIfExists(ctx.usersLua) ?? '';
  let code = 0;
  for (const [usr, prof] of userProfilePairs(text)) {
    try {
      code = await updateProfileMain(ctx, [usr, prof], io);
    } catch (err) {
      // bash ran each row in a child process: a crash printed its own
      // error and the loop continued; mirror that per pair
      const msg = err instanceof Error ? err.message : String(err);
      io.err.write(`${msg}\n`);
      code = 1;
    }
  }
  return code;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
