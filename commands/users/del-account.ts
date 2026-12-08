#!/usr/bin/env node
// del-account.ts — confirm, then delete an account: its row, the shared
// rate limit and the account-level own-domain rows
// (core/accounts/lifecycle.ts deleteAccount). The checks run before
// the prompt; the core re-checks.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { readAccountRow } from '../../core/accounts/accounts.ts';
import { deleteAccount } from '../../core/accounts/lifecycle.ts';
import { isValidName } from '../../core/pure/validate.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readAccountUserNames } from '../../core/users/users.ts';

const USAGE = 'usage: del-account <account>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // the usage, name, existence and has-users checks run before the
  // confirm prompt; deleteAccount re-runs them in the core
  const acct = args[0] ?? '';
  if (acct === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!isValidName(acct)) {
    throw new NxdError('invalid', `invalid name: ${acct}`);
  }
  // the account must exist in the store; a missing store file counts
  // as no accounts
  if (readAccountRow(ctx, acct) === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const users = readAccountUserNames(ctx, acct);
  if (users.length > 0) {
    throw new NxdError(
      'conflict',
      `account ${acct} still has users: ${users.map((u) => `${u} `).join('')}\n` +
        'delete them first with del-user.',
    );
  }

  if (!(await confirmOrCancel(io, `delete account ${acct}? (y/n) `))) {
    return 1;
  }

  // the row, the shared limit and the own-domain rows are deleted in the core
  await deleteAccount(ctx, acct);
  io.stdout.write(`account ${acct} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
