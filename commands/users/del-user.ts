#!/usr/bin/env node
// del-user.ts — confirm, then delete every profile of a user plus its
// rate limit and user-level own-domain rows (core/users/lifecycle.ts
// deleteUser). The first failed profile stops the loop.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { deleteUser } from '../../core/users/lifecycle.ts';
import { resolveStoreUser, storeProfilePairs } from '../../core/users/users.ts';

const USAGE = 'usage: del-user <id>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // missing user arg → usage
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    throw new NxdError('usage', USAGE);
  }
  const usr = resolveStoreUser(ctx, usrArg);
  // the user's profiles in seq (file) order; 'user not found'
  // fails on stderr like every other error
  const profs = storeProfilePairs(ctx)
    .filter(([u]) => u === usr)
    .map(([, p]) => p);
  if (profs.length === 0) {
    throw new NxdError(
      'not-found',
      `user not found: ${usr} (use the full id, e.g. nxd_public)`,
    );
  }
  io.out.write(`profiles in ${usr}: ${profs.join(' ')}\n`);
  // EOF without a newline (even a bare 'y') exits silently
  const ans = await confirm(io, `delete the whole user ${usr}? (y/n) `);
  if (ans === 'eof') {
    return 1;
  }
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  // each successful delete prints live via onDeleted (a later
  // cleanup failure must not swallow them); the first failed delete
  // prints 'stopped' on stderr after the inner error the delete itself
  // reported
  const res = await deleteUser(ctx, usr, {
    onDeleted: (prof) => io.out.write(`deleted ${usr}/${prof}.\n`),
    profs,
  });
  if (res.stopped) {
    io.err.write(`${res.stopped.cause}\n`);
    throw new NxdError(
      'failed',
      `stopped: could not delete ${res.stopped.profile}`,
    );
  }
  io.out.write(`user ${usr} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
