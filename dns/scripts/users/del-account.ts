#!/usr/bin/env node
// del-account.ts — delete an account (ports del-account.sh; set -e):
// refuses accounts that still have users, drops the account's rate
// limit and its own-domain groups (aa_/ad_).
import { constants } from 'node:os';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { applyLimit } from '../../../core/dnsdist/limits.ts';
import { ownDrop, ownHasGroups } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import { cmpStr } from '../../../core/pure/format.ts';
import { validName } from '../../../core/pure/validate.ts';
import { confirm, isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { atomicRewrite, readIfExists } from '../../../core/runtime/fsx.ts';
import { acctLines } from '../../../core/users/users.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // del-account.sh:6-7 — ${1:?usage}; valid_name ^[a-z0-9]+$
  const acct = args[0] ?? '';
  if (acct === '') {
    io.err.write('usage: del-account.sh <account>\n');
    return 1;
  }
  if (!validName(acct)) {
    io.err.write(`invalid name: ${acct}\n`);
    return 1;
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // del-account.sh:10 — grep -q 'id="ACCT"' (2>/dev/null)
  if (!accountsText.includes(`id="${acct}"`)) {
    io.err.write(`unknown account: ${acct}\n`);
    return 1;
  }
  // del-account.sh:11-16 — users of the account: every user="…" match on
  // acct="ACCT" lines, sort -u, tr '\n' ' ' (trailing space kept)
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const users = [
    ...new Set(
      acctLines(usersText, acct).flatMap((l) =>
        [...l.matchAll(/user="([^"]+)"/g)].map((m) => m[1]),
      ),
    ),
  ]
    .sort(cmpStr)
    .map((u) => `${u} `)
    .join('');
  if (users !== '') {
    io.err.write(`account ${acct} still has users: ${users}\n`);
    io.err.write('delete them first with del-user.\n');
    return 1;
  }
  // del-account.sh:17-18 — the confirm; 'eof' exits silently like the
  // bash `read` failure under set -e, 'no' prints cancelled
  const ans = await confirm(io, `delete account ${acct}? (y/n) `);
  if (ans === 'eof') {
    return 1;
  }
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  // del-account.sh:19 — sed -i '/id="ACCT"/d' re-reads the file at
  // write time: a fresh read keeps edits made during the confirm
  // (atomicRewrite keeps the file's owner/mode like sed -i)
  const fresh = readIfExists(ctx.accountsLua);
  if (fresh === null) {
    return 1;
  }
  atomicRewrite(
    ctx.accountsLua,
    fresh
      .split('\n')
      .filter((l) => !l.includes(`id="${acct}"`))
      .join('\n'),
  );
  // del-account.sh:20 — /usr/local/sbin/rate-limit.sh "@$ACCT" 0 >/dev/null
  const r = await applyLimit(ctx, `@${acct}`, '0');
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  // del-account.sh:22-24 — account-level own domains: drop the level's
  // groups and reload only when they exist; a drop failure skips the
  // reload and exits with the child's code like `own_drop && …`
  const t = {
    acct,
    hasDomain: false,
    label: `@${acct}`,
    level: 'account' as const,
    prof: '',
    usr: '',
  };
  try {
    if (await ownHasGroups(ctx, t)) {
      await ownDrop(ctx, t);
      await reloadLists(ctx);
    }
  } catch (err) {
    if (err instanceof ExecError) {
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
  // del-account.sh:25
  io.out.write(`account ${acct} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
