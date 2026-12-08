#!/usr/bin/env node
// rotate-sni.ts — replace one profile's DoH/DoT SNI with a new random
// name and re-render its mobileconfig: the SNI is the credential for
// both, so the profile must be installed again
// (core/profiles/lifecycle.ts rotateSni).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateSni } from '../../core/profiles/lifecycle.ts';
import { profileKey, updatedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: rotate-sni <account> <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // account, user and profile are separate args; the profile name is
  // not validated here
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const prof = args[2] ?? '';
  if (acct === '' || user === '' || prof === '') {
    throw new NxdError('usage', USAGE);
  }

  const key = profileKey(acct, user, prof);

  // the re-render's two lines print through the onRendered hook,
  // before the rotated line below
  await rotateSni(ctx, acct, user, prof, (certificateEndDate) => {
    for (const line of updatedProfileLines(prof, certificateEndDate)) {
      io.stdout.write(`${line}\n`);
    }
  });

  io.stdout.write(`SNI rotated for ${key}. install the profile again.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
