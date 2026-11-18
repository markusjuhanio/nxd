#!/usr/bin/env node
// show-users.ts — prints the account/user/profile/ECS rows that
// core/users/users.ts listUsers returns, sorted and grouped
// (sort -k1,1 -k2,2 -k4,4V; no secrets shown).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  cmpStr,
  compareVersion,
  padRight,
  qpsText,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { listUsers } from '../../core/users/users.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  const rows = listUsers(ctx).map((r) => ({
    ...r,
    line: `${r.account} ${r.user} ${r.profile} ${r.ecs}`,
  }));
  // show-users.sh:10 — sort -k1,1 -k2,2 -k4,4V; last resort = whole line
  rows.sort(
    (a, b) =>
      cmpStr(a.account, b.account) ||
      cmpStr(a.user, b.user) ||
      compareVersion(a.ecs, b.ecs) ||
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
    out += `    ${padRight(r.profile, 9)} ${r.ecs}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
