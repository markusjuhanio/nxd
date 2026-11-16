#!/usr/bin/env node
// del-user.ts — delete every profile of a user, then its rate limit and
// user-level own-domain groups (ports del-user.sh; NO set -e — every
// failure is tolerated exactly like bash).
import { Readable } from 'node:stream';

import type { PiFetch } from '../../../core/pihole/api.ts';
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { applyLimit } from '../../../core/dnsdist/limits.ts';
import { ownDrop, ownHasGroups } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import {
  confirmPartial,
  isMainModule,
  runEntry,
} from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import {
  parseUsersLua,
  resolveUser,
  userProfilePairs,
} from '../../../core/users/users.ts';
import { delProfile } from './del-profile.ts';

const USAGE = 'usage: del-user.sh <id>';

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const delUser = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
  piFetch: PiFetch = fetch,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // del-user.sh:6-8 — ${1:?usage}; resolve_user
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  // :9-11 — the user's profiles in file order; none → 'user not found'
  // on STDOUT (no >&2 in bash)
  const profs = userProfilePairs(usersText)
    .filter(([u]) => u === usr)
    .map(([, p]) => p);
  if (profs.length === 0) {
    io.out.write(`user not found: ${usr} (use the full id, e.g. nxd_public)\n`);
    return 1;
  }
  io.out.write(`profiles in ${usr}: ${profs.join(' ')}\n`);
  // :12-13 — NO set -e: `read` keeps partial input on EOF and the regex
  // still runs → empty stdin prints 'cancelled', a bare 'y' proceeds
  const ans = await confirmPartial(io, `delete the whole user ${usr}? (y/n) `);
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  // :14-16 — `echo yes | del-profile.sh "$USR" "$n"` per profile; the
  // first failure prints 'stopped' and exits (stdout)
  for (const prof of profs) {
    const code = await delProfile(
      ctx,
      [usr, prof],
      { ...io, in: Readable.from(['yes\n']) },
      piFetch,
    );
    if (code !== 0) {
      io.out.write(`stopped: could not delete ${prof}\n`);
      return 1;
    }
  }
  // :17 — clear the user's rate limit when limits.lua has a
  // "^ *USR = " key (grep -q per line; file may not exist → skip)
  const limitsText = readIfExists(ctx.limitsLua);
  if (
    limitsText !== null &&
    limitsText.split('\n').some((l) => new RegExp(`^ *${usr} = `).test(l))
  ) {
    // rate-limit.sh "$USR" 0 >/dev/null — stdout was discarded, stderr
    // stays visible; no set -e so a failure only continues
    try {
      const lr = await applyLimit(ctx, usr, '0');
      if (!lr.ok) {
        io.err.write(`${lr.message}\n`);
      }
    } catch (err) {
      io.err.write(`${errText(err)}\n`);
    }
  }
  // :19-21 — LEVEL=user own domains (groups ua_/ud_): drop them and
  // reload only when they exist; EVERY failure is swallowed — bash has
  // no set -e here so own_drop failing still reaches the final echo
  const t = {
    acct: '',
    hasDomain: false,
    label: `${usr} (all profiles)`,
    level: 'user' as const,
    prof: '',
    usr,
  };
  try {
    if (await ownHasGroups(ctx, t)) {
      await ownDrop(ctx, t);
      await reloadLists(ctx);
    }
  } catch (err) {
    if (!(err instanceof ExecError)) {
      throw err;
    }
    io.err.write(`${errText(err)}\n`);
  }
  // :22
  io.out.write(`user ${usr} deleted.\n`);
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  delUser(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
