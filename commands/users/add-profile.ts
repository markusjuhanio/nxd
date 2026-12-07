#!/usr/bin/env node
// add-profile.ts — create one profile for a user: random DoT
// SNI + download path, signed mobileconfig, probes
// (core/profiles/lifecycle.ts addProfile).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addProfile } from '../../core/profiles/lifecycle.ts';
import { addedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: add-profile <account> <user> [profile]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // account and user are separate args; a missing or empty profile
  // arg means 'default'
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  if (acct === '' || user === '') {
    throw new NxdError('usage', USAGE);
  }
  const added = await addProfile(ctx, acct, user, args[2] || 'default');

  for (const line of addedProfileLines(added)) {
    io.stdout.write(`${line}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
