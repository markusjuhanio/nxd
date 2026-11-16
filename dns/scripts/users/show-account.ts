#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { findAccount } from '../../../core/accounts/accounts.ts';
import { limitValue, parseLimitsLua } from '../../../core/dnsdist/limits.ts';
import {
  cmpStr,
  compareVersion,
  padRight,
  readFields,
} from '../../../core/pure/format.ts';
// show-account.ts — one account: contact, usage, limits, users, profiles
// (ports show-account.sh).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import {
  accountRowStats,
  acctLines,
  luaField,
} from '../../../core/users/users.ts';

const USAGE = 'usage: show-account.sh <account>';

interface ProfRow {
  ecs: string;
  line: string;
  profile: string;
  user: string;
}

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const acct = args[0];
  if (!acct) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // show-account.sh:8 — [[ "$ACCT" =~ ^[a-z0-9]+$ ]]
  if (!/^[a-z0-9]+$/.test(acct)) {
    io.err.write('account must be a-z0-9\n');
    return 1;
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  const f = findAccount(accountsText, acct);
  if (f === null) {
    io.err.write(`unknown account: ${acct}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const lim = (key: string): string => {
    const v = limitValue(limits, key);
    return v === undefined ? 'none' : `${v} qps`;
  };
  // show-account.sh:16-17 — nu/np over the acct-matching lines
  const stats = accountRowStats(usersText, acct);
  let out = `account: ${acct}\n`;
  out += `  ${f.contact}\n`;
  out += `users ${stats.users}/${f.maxUsers} · profiles ${stats.profiles}/${f.maxProfiles} · shared limit: ${lim(`@${acct}`)}\n`;
  const lines = acctLines(usersText, acct);
  if (lines.length === 0) {
    out += '\nno users\n';
    io.out.write(out);
    return 0;
  }
  // show-account.sh:23-26 — emit "user profile ecs" per line, sort
  // -k1,1 -k3,3V (user, then ecs version; profile is not a sort key)
  const rows: ProfRow[] = lines.map((l) => {
    const line = `${luaField(l, 'user')} ${luaField(l, 'profile')} ${luaField(l, 'ecs')}`;
    const [user, profile, ecs] = readFields(line, 3);
    return { ecs, line, profile, user };
  });
  rows.sort(
    (a, b) =>
      cmpStr(a.user, b.user) ||
      compareVersion(a.ecs, b.ecs) ||
      cmpStr(a.line, b.line),
  );
  let pu = '';
  for (const r of rows) {
    if (r.user !== pu) {
      out += '\n';
      out += `${r.user} · per-profile limit: ${lim(r.user)}\n`;
      pu = r.user;
    }
    out += `  ${padRight(r.profile, 9)} ${r.ecs}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
