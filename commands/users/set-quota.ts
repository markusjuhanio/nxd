#!/usr/bin/env node
// set-quota.ts — user/profile limits of an account
// (core/accounts/lifecycle.ts setAccountQuota, core/commands split
// step 4). The usage check and the echo live here.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { setAccountQuota } from '../../core/accounts/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: set-quota <account> <max-users> <max-profiles>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // set-quota.sh:7-9 — ${N:?usage}: unset or empty arg → usage error
  const acct = args[0] ?? '';
  const mu = args[1] ?? '';
  const mp = args[2] ?? '';
  if (acct === '' || mu === '' || mp === '') {
    throw new NxdError('usage', USAGE);
  }
  await setAccountQuota(ctx, acct, mu, mp);
  // set-quota.sh:21 — the echo (raw args: '08' stays '08')
  io.out.write(`quota for ${acct}: ${mu} users, ${mp} profiles\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
