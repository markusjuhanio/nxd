#!/usr/bin/env node
// show-profile.ts — prints one profile's install links and names from
// core/users/users.ts getProfile (secrets — keep local).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { buildMobileconfigUrl } from '../../core/pure/doh.ts';
import { profileKey } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { getProfile } from '../../core/users/users.ts';

const USAGE = 'usage: show-profile <account> <user> <profile>';

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const prof = args[2] ?? '';
  if (acct === '' || user === '' || prof === '') {
    throw new NxdError('usage', USAGE);
  }

  const d = getProfile(ctx, acct, user, prof);

  io.stdout.write(`name:      ${profileKey(d.account, d.user, d.profile)}\n`);
  io.stdout.write(`DoH URL:   ${d.dohUrl}\n`);
  io.stdout.write(`DoT name:  ${d.dotName}\n`);
  io.stdout.write(`profile:   ${buildMobileconfigUrl(d.domain, d.dlPath)}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
