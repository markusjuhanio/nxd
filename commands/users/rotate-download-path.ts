#!/usr/bin/env node
// rotate-download-path.ts — replace one profile's download path with a
// new random one, re-render its mobileconfig into the new dir and remove
// the old dir (core/profiles/lifecycle.ts rotateDownloadPath).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateDownloadPath } from '../../core/profiles/lifecycle.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: rotate-download-path <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // rotate-download-path.sh:9-13 — ${1:?usage}; resolve_user; ${2:?usage}
  // is checked AFTER resolve_user (no profile-name validation in bash)
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    throw new NxdError('usage', USAGE);
  }
  const r = resolveUser(
    parseUsersLua(readIfExists(ctx.usersLua) ?? ''),
    usrArg,
  );
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  const prof = args[1] ?? '';
  if (prof === '') {
    throw new NxdError('usage', USAGE);
  }
  // :19-22 — the re-render's two lines print via the onRendered hook so
  // a trailing rm failure still leaves them on screen (bash printed
  // them before the old-dir and .bak removals); then the rotated line
  await rotateDownloadPath(ctx, usr, prof, (enddate) => {
    for (const line of updatedProfileLines(prof, enddate)) {
      io.out.write(`${line}\n`);
    }
  });
  io.out.write(`download path rotated for ${usr}/${prof}. old link is dead.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
