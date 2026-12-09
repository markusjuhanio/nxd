#!/usr/bin/env node
// show-account.ts — prints one account: contact, usage, limits, users and
// profiles from core/accounts/accounts.ts getAccount.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getAccount } from '../../core/accounts/accounts.ts';
import { compareStrings, formatQpsLimit } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  const acct = args[0];
  if (!acct) {
    throw new NxdError('usage', 'usage: show-account <account>');
  }
  const d = getAccount(ctx, acct);
  let out = `account: ${d.account}\n`;
  out += `  ${d.contact}\n`;
  out += `  partner: ${d.partner ?? 'direct'}\n`;
  out += `users ${d.userCount}/${d.maxUsers} · profiles ${d.profileCount}/${d.maxProfiles} · shared limit: ${formatQpsLimit(d.limit)}\n`;
  if (d.rows.length === 0) {
    out += '\nno users\n';
    io.stdout.write(out);
    return 0;
  }

  // sort by user; equal users sort by the whole line
  const rows = d.rows.map((r) => ({
    ...r,
    line: `${r.user} ${r.profile}`,
  }));
  rows.sort(
    (a, b) => compareStrings(a.user, b.user) || compareStrings(a.line, b.line),
  );

  let pu = '';
  for (const r of rows) {
    if (r.user !== pu) {
      out += '\n';
      out += `${r.user} · per-profile limit: ${formatQpsLimit(r.userLimit)}\n`;
      pu = r.user;
    }
    out += `  ${r.profile}\n`;
  }

  io.stdout.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
