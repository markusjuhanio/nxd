#!/usr/bin/env node
// show-accounts.ts — prints all accounts: usage, limits, contact
// (contact on its own line for phone terminals).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { listAccounts } from '../../core/accounts/accounts.ts';
import { padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { isFile } from '../../core/runtime/fsx.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  // show-accounts.sh:8 — [ -f "$A" ] || "no accounts"; the store file is
  // the gate since b2-2 (an existing but empty store prints the header)
  if (!isFile(ctx.dataDb)) {
    io.out.write('no accounts\n');
    return 0;
  }
  let out = `${padRight('ACCOUNT', 9)} ${padRight('USERS', 6)} ${padRight('PROFILES', 9)} QPS\n`;
  for (const a of listAccounts(ctx)) {
    // show-accounts.sh:18-19 — "-" when no limit, bare number otherwise
    out += `${padRight(a.account, 9)} ${padRight(`${a.userCount}/${a.maxUsers}`, 6)} ${padRight(`${a.profileCount}/${a.maxProfiles}`, 9)} ${a.limit ?? '-'}\n`;
    out += `  ${a.contact}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
