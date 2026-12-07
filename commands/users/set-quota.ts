#!/usr/bin/env node
// set-quota.ts — user/profile limits of an account
// (core/accounts/lifecycle.ts setAccountQuota). The usage check and
// the printing live here.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { setAccountQuota } from '../../core/accounts/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: set-quota <account> <max-users> <max-profiles>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const mu = args[1] ?? '';
  const mp = args[2] ?? '';
  if (acct === '' || mu === '' || mp === '') {
    throw new NxdError('usage', USAGE);
  }

  await setAccountQuota(ctx, acct, mu, mp);

  // print the quota as typed — '08' stays '08'
  io.stdout.write(`quota for ${acct}: ${mu} users, ${mp} profiles\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
