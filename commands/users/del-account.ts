#!/usr/bin/env node
// del-account.ts — confirm, then delete an account: its row, the shared
// rate limit and the account-level own-domain groups
// (core/accounts/lifecycle.ts deleteAccount, core/commands split step
// 4). The checks run before the prompt like today; the core re-checks.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { accountRow } from '../../core/accounts/accounts.ts';
import { deleteAccount } from '../../core/accounts/lifecycle.ts';
import { validName } from '../../core/pure/validate.ts';
import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { accountUsers } from '../../core/users/users.ts';

const USAGE = 'usage: del-account <account>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // del-account.sh:6-16 — usage, name, existence and has-users checks
  // run BEFORE the confirm; the core re-runs them inside deleteAccount
  const acct = args[0] ?? '';
  if (acct === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!validName(acct)) {
    throw new NxdError('invalid', `invalid name: ${acct}`);
  }
  // del-account.sh:10 — unknown account; the store row is the source
  // since b2-2 (a missing store reads as no accounts)
  if (accountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const users = accountUsers(readIfExists(ctx.usersLua) ?? '', acct);
  if (users.length > 0) {
    throw new NxdError(
      'conflict',
      `account ${acct} still has users: ${users.map((u) => `${u} `).join('')}\n` +
        'delete them first with del-user.',
    );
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
  // del-account.sh:19-24 — row delete + limit clear + own groups (core)
  await deleteAccount(ctx, acct);
  // del-account.sh:25
  io.out.write(`account ${acct} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
