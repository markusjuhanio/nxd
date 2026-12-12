#!/usr/bin/env node
// show-users.ts — prints the account/user/profile rows that
// core/users/users.ts listUsers returns, sorted and grouped (no
// secrets shown).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  compareStrings,
  formatQpsLimit,
  userKey,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { listUsers } from '../../core/users/users.ts';

export const main = (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): number => {
  const rows = listUsers(ctx).map((r) => ({
    ...r,
    line: `${r.account} ${r.user} ${r.profile}`,
    userKey: userKey(r.account, r.user),
  }));
  // sort by account, then user; equal rows sort by the whole line
  rows.sort(
    (a, b) =>
      compareStrings(a.account, b.account) ||
      compareStrings(a.user, b.user) ||
      compareStrings(a.line, b.line),
  );
  let output = '';
  let previousAccount = '';
  let previousUser = '';

  for (const row of rows) {
    if (row.account !== previousAccount) {
      const separator = previousAccount === '' ? '' : '\n';
      output += `${separator}${row.account} · shared limit: ${formatQpsLimit(row.accountLimit)}\n`;
      previousAccount = row.account;
      previousUser = '';
    }
    if (row.userKey !== previousUser) {
      output += `  ${row.userKey} · per-profile limit: ${formatQpsLimit(row.userLimit)}\n`;
      previousUser = row.userKey;
    }
    output += `    ${row.profile}\n`;
  }
  io.stdout.write(output);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
