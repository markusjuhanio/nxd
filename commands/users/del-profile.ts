#!/usr/bin/env node
// del-profile.ts — confirm, then delete one profile: the store row,
// mobileconfig dir + uuid state, stats rows, own-domain rows
// (core/profiles/lifecycle.ts deleteProfile).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { deleteProfile } from '../../core/profiles/lifecycle.ts';
import { profileKey } from '../../core/pure/format.ts';
import { isValidName } from '../../core/pure/validate.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { storeProfileRow } from '../../core/users/users.ts';

const USAGE = 'usage: del-profile <account> <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // account, user and profile are separate args; the profile name is
  // validated
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  const prof = args[2] ?? '';
  if (acct === '' || user === '' || prof === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!isValidName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  // the row check happens here so a missing profile fails before the
  // prompt; deleteProfile checks again for callers that skip this step
  const row = storeProfileRow(ctx, acct, user, prof);
  const key = profileKey(acct, user, prof);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${key}`);
  }

  if (!(await confirmOrCancel(io, `delete ${key}? (y/n) `))) {
    return 1;
  }

  await deleteProfile(ctx, acct, user, prof);
  io.stdout.write(`deleted ${key}.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
