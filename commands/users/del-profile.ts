#!/usr/bin/env node
// del-profile.ts — confirm, then delete one profile: the store row,
// mobileconfig dir + uuid state, stats rows, own-domain rows
// (core/profiles/lifecycle.ts deleteProfile).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { deleteProfile } from '../../core/profiles/lifecycle.ts';
import { validName } from '../../core/pure/validate.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser, storeProfileRow } from '../../core/users/users.ts';

const USAGE = 'usage: del-profile <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // a missing user arg is a usage error. The profile usage check
  // comes after the user resolves. The profile name is validated.
  const usrArg = args[0];
  if (!usrArg) {
    throw new NxdError('usage', USAGE);
  }
  const usr = resolveStoreUser(ctx, usrArg);
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  // the row check happens here so a missing profile fails before the
  // prompt; deleteProfile checks again for callers that skip this step
  const row = storeProfileRow(ctx, usr, prof);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }

  if (!(await confirmOrCancel(io, `delete ${usr}/${prof}? (y/n) `))) {
    return 1;
  }

  await deleteProfile(ctx, usr, prof);
  io.out.write(`deleted ${usr}/${prof}.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
