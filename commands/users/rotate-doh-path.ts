#!/usr/bin/env node
// rotate-doh-path.ts — replace one profile's DoH path with a new random
// one and re-render its mobileconfig (core/profiles/lifecycle.ts
// rotateDohPath).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { rotateDohPath } from '../../core/profiles/lifecycle.ts';
import { updatedProfileLines } from '../../core/pure/format.ts';
import { validName } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../core/users/users.ts';

const USAGE = 'usage: rotate-doh-path <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // rotate-doh-path.sh:9-15 — ${1:?usage}; resolve_user; ${2:?usage} is
  // checked AFTER resolve_user; valid_name on the profile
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
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // :21-23 — the re-render's two lines print via the onRendered hook so
  // a trailing `rm -f .bak` failure still leaves them on screen (bash
  // printed them before the rm); then the rotated line
  await rotateDohPath(ctx, usr, prof, (enddate) => {
    for (const line of updatedProfileLines(prof, enddate)) {
      io.out.write(`${line}\n`);
    }
  });
  io.out.write(
    `DoH path rotated for ${usr}/${prof}. install the profile again.\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
