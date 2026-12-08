#!/usr/bin/env node
// update-all-profiles.ts — re-sign every profile row's iOS DoH profile
// in the store (core/profiles/mobileconfig.ts updateProfile). A
// failure shows in output and the loop continues; any failure exits 1.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { updateProfile } from '../../core/profiles/mobileconfig.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { isValidName } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { errorText, NxdError } from '../../core/runtime/errors.ts';
import { profileRefsOf, readProfiles } from '../../core/users/users.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  // one store read, in file order; the refs are each row's
  // acct/user/profile triple
  const refs = profileRefsOf(readProfiles(ctx));

  let failed = 0;
  for (const ref of refs) {
    try {
      // each row's profile goes through the same check
      // update-profile applies
      if (!isValidName(ref.profile)) {
        throw new Error(`invalid name: ${ref.profile}`);
      }
      const { certificateEndDate } = await updateProfile(
        ctx,
        ref.acct,
        ref.user,
        ref.profile,
      );
      for (const line of updatedProfileLines(ref.profile, certificateEndDate)) {
        io.stdout.write(`${line}\n`);
      }
    } catch (err) {
      // a per-row failure prints its own error and the loop continues
      io.stderr.write(`${errorText(err)}\n`);
      failed++;
    }
  }

  if (failed > 0) {
    throw new NxdError('failed', `${failed} of ${refs.length} profiles failed`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
