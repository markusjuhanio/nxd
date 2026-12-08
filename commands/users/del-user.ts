#!/usr/bin/env node
// del-user.ts — confirm, then delete every profile of a user plus its
// rate limit and user-level own-domain rows (core/users/lifecycle.ts
// deleteUser). The first failed profile stops the loop.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { userKey } from '../../core/pure/format.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { deleteUser } from '../../core/users/lifecycle.ts';
import { readProfileRefs } from '../../core/users/users.ts';

const USAGE = 'usage: del-user <account> <user>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  if (acct === '' || user === '') {
    throw new NxdError('usage', USAGE);
  }

  const usr = userKey(acct, user);

  // the user's profiles in file order; 'user not found' fails on
  // stderr like every other error
  const profs = readProfileRefs(ctx)
    .filter((r) => r.acct === acct && r.user === user)
    .map((r) => r.profile);
  if (profs.length === 0) {
    throw new NxdError('not-found', `user not found: ${usr}`);
  }
  io.stdout.write(`profiles in ${usr}: ${profs.join(' ')}\n`);

  if (!(await confirmOrCancel(io, `delete the whole user ${usr}? (y/n) `))) {
    return 1;
  }

  // each successful delete prints right away through onDeleted, so a
  // later cleanup failure cannot swallow those lines. The first failed
  // delete prints 'stopped' on stderr after the error the delete itself
  // reported.
  const res = await deleteUser(ctx, acct, user, {
    onDeleted: (prof) => io.stdout.write(`deleted ${usr}/${prof}.\n`),
    profiles: profs,
  });
  if (res.stopped) {
    io.stderr.write(`${res.stopped.cause}\n`);
    throw new NxdError(
      'failed',
      `stopped: could not delete ${res.stopped.profile}`,
    );
  }
  io.stdout.write(`user ${usr} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
