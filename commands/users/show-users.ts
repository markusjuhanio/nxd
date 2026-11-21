#!/usr/bin/env node
// show-users.ts — prints the account/user/profile rows that
// core/users/users.ts listUsers returns, sorted and grouped
// (sort -k1,1 -k2,2 + whole-line; no secrets shown).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { cmpStr, qpsText } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { listUsers } from '../../core/users/users.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  const rows = listUsers(ctx).map((r) => ({
    ...r,
    line: `${r.account} ${r.user} ${r.profile}`,
  }));
  // show-users.sh:10 — sort -k1,1 -k2,2 (the -k4,4V ECS key left with
  // C2-2); last resort = whole line
  rows.sort(
    (a, b) =>
      cmpStr(a.account, b.account) ||
      cmpStr(a.user, b.user) ||
      cmpStr(a.line, b.line),
  );
  let out = '';
  let pa = '';
  let pu = '';
  for (const r of rows) {
    if (r.account !== pa) {
      if (pa !== '') {
        out += '\n';
      }
      out += `${r.account} · shared limit: ${qpsText(r.accountLimit)}\n`;
      pa = r.account;
      pu = '';
    }
    if (r.user !== pu) {
      out += `  ${r.user} · per-profile limit: ${qpsText(r.userLimit)}\n`;
      pu = r.user;
    }
    out += `    ${r.profile}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
