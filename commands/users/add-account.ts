#!/usr/bin/env node
// add-account.ts — create an account in the store plus the shared 150
// qps account limit in one transaction (core/accounts/lifecycle.ts
// addAccount, core/commands split step 4; the store since roadmap 2
// b2-2). The usage check and the printing live here.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addAccount } from '../../core/accounts/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: add-account <contact-email> [id]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // add-account.sh:7-8 — ${1:?usage}; ${2:-} unset or empty → generated
  const contact = args[0] ?? '';
  if (contact === '') {
    throw new NxdError('usage', USAGE);
  }
  // onCreated fires after the committed writeStore — a publish failure
  // means no 'account created:' line, like the old applyLimit failure
  // after the file write
  await addAccount(ctx, contact, {
    id: args[1],
    onCreated: (id) => io.out.write(`account created: ${id}\n`),
  });
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
