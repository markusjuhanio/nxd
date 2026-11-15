#!/usr/bin/env node
import type { Io } from '../../../core/cli.ts';
import type { ServerContext } from '../../../core/context.ts';

// show-accounts.ts — all accounts: usage, limits, contact
// (ports show-accounts.sh; contact on its own line for phone terminals).
import { isMainModule, runEntry } from '../../../core/cli.ts';
import { accountIds, findAccount } from '../../../core/data/accounts.ts';
import { limitValue, parseLimitsLua } from '../../../core/data/limits.ts';
import { accountRowStats } from '../../../core/data/users.ts';
import { isFile, readIfExists } from '../../../core/fsx.ts';
import { padRight } from '../../../core/pure/format.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  // show-accounts.sh:8 — [ -f "$A" ] || "no accounts"
  if (!isFile(ctx.accountsLua)) {
    io.out.write('no accounts\n');
    return 0;
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  let out = `${padRight('ACCOUNT', 9)} ${padRight('USERS', 6)} ${padRight('PROFILES', 9)} QPS\n`;
  for (const id of accountIds(accountsText)) {
    const f = findAccount(accountsText, id);
    if (f === null) {
      continue;
    }
    const stats = accountRowStats(usersText, id);
    // show-accounts.sh:18-19 — "-" when no limit, bare number otherwise
    const v = limitValue(limits, `@${id}`);
    const lim = v === undefined ? '-' : v;
    out += `${padRight(id, 9)} ${padRight(`${stats.users}/${f.maxUsers}`, 6)} ${padRight(`${stats.profiles}/${f.maxProfiles}`, 9)} ${lim}\n`;
    out += `  ${f.contact}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
