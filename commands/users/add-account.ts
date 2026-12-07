#!/usr/bin/env node
// add-account.ts — create an account in the store plus the shared 150
// qps account limit in one transaction (core/accounts/lifecycle.ts
// addAccount). The usage check and the printing live here.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addAccount } from '../../core/accounts/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: add-account <contact-email> [id]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // a missing or empty contact is a usage error
  const contact = args[0] ?? '';
  if (contact === '') {
    throw new NxdError('usage', USAGE);
  }
  // the hook fires after the store write — if the write fails, no
  // 'account created:' line prints
  await addAccount(ctx, contact, {
    id: args[1],
    onCreated: (id) => io.stdout.write(`account created: ${id}\n`),
  });
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
