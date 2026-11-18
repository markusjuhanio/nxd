#!/usr/bin/env node
// del-user.ts — confirm, then delete every profile of a user plus its
// rate limit and user-level own-domain groups (core/users/lifecycle.ts
// deleteUser). The first failed profile stops the loop.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { deleteUser } from '../../core/users/lifecycle.ts';
import {
  parseUsersLua,
  resolveUser,
  userProfilePairs,
} from '../../core/users/users.ts';

const USAGE = 'usage: del-user <id>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // del-user.sh:6-8 — ${1:?usage}; resolve_user
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    throw new NxdError('usage', USAGE);
  }
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // :9-11 — the user's profiles in file order; 'user not found' now
  // fails on stderr like every other error (was stdout in bash)
  const profs = userProfilePairs(usersText)
    .filter(([u]) => u === usr)
    .map(([, p]) => p);
  if (profs.length === 0) {
    throw new NxdError(
      'not-found',
      `user not found: ${usr} (use the full id, e.g. nxd_public)`,
    );
  }
  io.out.write(`profiles in ${usr}: ${profs.join(' ')}\n`);
  // :12-13 — bash had NO set -e here so EOF kept partial input; the
  // split decision aligns del-user with the other deletes: `confirm`,
  // EOF without a newline (even a bare 'y') exits silently
  const ans = await confirm(io, `delete the whole user ${usr}? (y/n) `);
  if (ans === 'eof') {
    return 1;
  }
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  // :14-16 — each successful delete prints live via onDeleted (a later
  // cleanup failure must not swallow them); the first failed delete
  // prints 'stopped' (now stderr, was stdout) after the inner error the
  // delete itself reported
  const res = await deleteUser(ctx, usr, {
    onDeleted: (prof) => io.out.write(`deleted ${usr}/${prof}.\n`),
    profs,
  });
  if (res.stopped) {
    io.err.write(`${res.stopped.cause}\n`);
    io.err.write(`stopped: could not delete ${res.stopped.profile}\n`);
    return 1;
  }
  // :22
  io.out.write(`user ${usr} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
