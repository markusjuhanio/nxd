// update-all-profiles.ts — re-signs the profile of every user/profile row
// in users.lua (ports update-all-profiles.sh): the bash grep+sed+read
// pair extraction becomes userProfilePairs, and each pair runs the
// update-profile entry in-process (bash spawned the .sh per row; no
// set -e, so a failure only shows in output and the exit status is the
// LAST profile's).
import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { readIfExists } from '../runtime/fsx.ts';
import { userProfilePairs } from '../users/users.ts';
import { updateProfileCmd } from './update-profile.ts';

export const updateAllProfiles = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const text = readIfExists(ctx.usersLua) ?? '';
  let code = 0;
  for (const [usr, prof] of userProfilePairs(text)) {
    try {
      code = await updateProfileCmd(ctx, [usr, prof], io);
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
