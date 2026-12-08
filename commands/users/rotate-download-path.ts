#!/usr/bin/env node
// rotate-download-path.ts — replace one profile's download path with a
// new random one, re-render its mobileconfig into the new dir and remove
// the old dir (core/profiles/lifecycle.ts rotateDownloadPath).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateDownloadPath } from '../../core/profiles/lifecycle.ts';
import { profileKey, updatedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: rotate-download-path <account> <user> <profile>';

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
  await rotateDownloadPath(ctx, acct, user, prof, (certificateEndDate) => {
    for (const line of updatedProfileLines(prof, certificateEndDate)) {
      io.stdout.write(`${line}\n`);
    }
  });

  io.stdout.write(`download path rotated for ${key}. old link is dead.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
