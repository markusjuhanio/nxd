#!/usr/bin/env node
// show-account.ts — prints one account: contact, usage, limits, users and
// profiles from core/accounts/accounts.ts getAccount.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getAccount } from '../../core/accounts/accounts.ts';
import {
  cmpStr,
  compareVersion,
  padRight,
  qpsText,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const acct = args[0];
  if (!acct) {
    throw new NxdError('usage', 'usage: show-account <account>');
  }
  const d = getAccount(ctx, acct);
  let out = `account: ${d.account}\n`;
  out += `  ${d.contact}\n`;
  out += `users ${d.userCount}/${d.maxUsers} · profiles ${d.profileCount}/${d.maxProfiles} · shared limit: ${qpsText(d.limit)}\n`;
  if (d.rows.length === 0) {
    out += '\nno users\n';
    io.out.write(out);
    return 0;
  }
  // show-account.sh:23-26 — sort -k1,1 -k3,3V (user, then ecs version;
  // profile is not a sort key; last resort = whole line)
  const rows = d.rows.map((r) => ({
    ...r,
    line: `${r.user} ${r.profile} ${r.ecs}`,
  }));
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
      out += `${r.user} · per-profile limit: ${qpsText(r.userLimit)}\n`;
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
