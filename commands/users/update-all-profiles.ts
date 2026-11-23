#!/usr/bin/env node
// update-all-profiles.ts — re-sign every profile row's iOS DoH profile
// in the store (core/profiles/mobileconfig.ts updateProfile).
// Bash ran each row in a child without set -e: a failure shows in output
// and the loop continues; the split additionally fixes the exit code —
// bash took the LAST profile's status, now any failure exits 1
// (decision 2026-11-17 hidden error #6).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { updateProfile } from '../../core/profiles/mobileconfig.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { validName } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { errText, NxdError } from '../../core/runtime/errors.ts';
import {
  profilePairsOf,
  resolveUser,
  storeProfiles,
} from '../../core/users/users.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  // one store read (seq/file order since b3-1); the pairs are the rows'
  // (user, profile) — the old userProfilePairs grep's output shape
  const rows = storeProfiles(ctx);
  const pairs = profilePairsOf(rows);
  let failed = 0;
  for (const [usrArg, prof] of pairs) {
    try {
      // the old loop ran the update-profile.sh command per row, so its
      // arg checks apply to store rows exactly like before
      const r = resolveUser(rows, usrArg);
      if (!r.ok) {
        throw new Error(r.message);
      }
      if (!validName(prof)) {
        throw new Error(`invalid name: ${prof}`);
      }
      const { enddate } = await updateProfile(ctx, r.user, prof);
      for (const line of updatedProfileLines(prof, enddate)) {
        io.out.write(`${line}\n`);
      }
    } catch (err) {
      // a per-row failure printed its own error and the loop continued
      io.err.write(`${errText(err)}\n`);
      failed++;
    }
  }
  if (failed > 0) {
    throw new NxdError(
      'failed',
      `${failed} of ${pairs.length} profiles failed`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
