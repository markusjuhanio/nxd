#!/usr/bin/env node
// update-profile.ts — rebuild, sign and install the iOS DoH profile for
// one dnsdist profile (core/profiles/mobileconfig.ts updateProfile).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { updateProfile } from '../../core/profiles/mobileconfig.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { isValidName } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: update-profile <account> <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const prof = args[2] ?? '';
  if (acct === '' || user === '' || prof === '') {
    throw new NxdError('usage', USAGE);
  }

  // add-profile already enforces [a-z0-9]+ for every profile it
  // creates, so only a hand-typed name hits this check
  if (!isValidName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  const { certificateEndDate } = await updateProfile(ctx, acct, user, prof);
  for (const line of updatedProfileLines(prof, certificateEndDate)) {
    io.stdout.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
