#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { limitValue, parseLimitsLua } from '../../../core/dnsdist/limits.ts';
import {
  cmpStr,
  compareVersion,
  padRight,
  readFields,
} from '../../../core/pure/format.ts';
// show-users.ts — accounts, users, profiles, ECS addresses and rate limits
// (ports show-users.sh; no secrets shown).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua } from '../../../core/users/users.ts';

interface Row {
  acct: string;
  ecs: string;
  line: string;
  profile: string;
  user: string;
}

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  const users = parseUsersLua(readIfExists(ctx.usersLua) ?? '');
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  // show-users.sh:5 — lim(): rate-limit.sh lookup, "none" or "N qps"
  const lim = (key: string): string => {
    const v = limitValue(limits, key);
    return v === undefined ? 'none' : `${v} qps`;
  };
  const rows: Row[] = users.map((r) => {
    const line = `${r.acct} ${r.user} ${r.profile} ${r.ecs}`;
    const [acct, user, profile, ecs] = readFields(line, 4);
    return { acct, ecs, line, profile, user };
  });
  // show-users.sh:10 — sort -k1,1 -k2,2 -k4,4V; last resort = whole line
  rows.sort(
    (a, b) =>
      cmpStr(a.acct, b.acct) ||
      cmpStr(a.user, b.user) ||
      compareVersion(a.ecs, b.ecs) ||
      cmpStr(a.line, b.line),
  );
  let out = '';
  let pa = '';
  let pu = '';
  for (const r of rows) {
    if (r.acct !== pa) {
      if (pa !== '') {
        out += '\n';
      }
      out += `${r.acct} · shared limit: ${lim(`@${r.acct}`)}\n`;
      pa = r.acct;
      pu = '';
    }
    if (r.user !== pu) {
      out += `  ${r.user} · per-profile limit: ${lim(r.user)}\n`;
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
