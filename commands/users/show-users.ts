#!/usr/bin/env node
// show-users.ts — prints the account/user/profile rows that
// core/users/users.ts listUsers returns, sorted and grouped (no
// secrets shown).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { userKey } from '../../core/pure/format.ts';
import { compareStrings, formatQpsLimit } from '../../core/pure/format.ts';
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
  let out = '';
  let pa = '';
  let pu = '';

  for (const r of rows) {
    if (r.account !== pa) {
      if (pa !== '') {
        out += '\n';
      }
      out += `${r.account} · shared limit: ${formatQpsLimit(r.accountLimit)}\n`;
      pa = r.account;
      pu = '';
    }
    if (r.userKey !== pu) {
      out += `  ${r.userKey} · per-profile limit: ${formatQpsLimit(r.userLimit)}\n`;
      pu = r.userKey;
    }
    out += `    ${r.profile}\n`;
  }
  io.stdout.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
