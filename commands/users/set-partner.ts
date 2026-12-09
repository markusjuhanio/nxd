#!/usr/bin/env node
// set-partner.ts — assign an account to a partner, or back to direct
// with the keyword 'direct' (core/accounts/lifecycle.ts
// setAccountPartner). The usage check and the printing live here.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { setAccountPartner } from '../../core/accounts/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: set-partner <account> <partner|direct>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const account = args[0] ?? '';
  const partnerArg = args[1] ?? '';
  if (account === '' || partnerArg === '') {
    throw new NxdError('usage', USAGE);
  }

  await setAccountPartner(
    ctx,
    account,
    partnerArg === 'direct' ? null : partnerArg,
  );
  io.stdout.write(`account ${account} partner: ${partnerArg}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
