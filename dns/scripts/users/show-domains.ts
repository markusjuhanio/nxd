#!/usr/bin/env node
// show-domains.ts — own allow/deny domains of a profile, a user (all
// levels) or an account (ports show-domains.sh).
import { constants } from 'node:os';

import type { OwnTarget } from '../../../core/pihole/own-domains.ts';
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { ownList, resolveOwnTarget } from '../../../core/pihole/own-domains.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../../core/users/users.ts';

const USAGE = 'usage: show-domains <user> [profile|all]  or  @<account>';

// show-domains.sh:12-17 — own_list first, then "title · count" and the
// indented lines. own_list's pipeline ends in sed, so a pihole-FTL failure
// still prints degraded "· 0"/"  none" sections; only a spawn-level error
// rejects here.
const show = async (
  ctx: ServerContext,
  io: Io,
  title: string,
  target: OwnTarget,
): Promise<number> => {
  let lines: string[];
  try {
    lines = await ownList(ctx, target);
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e exits with the child's status; a signal death is 128+n
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
  io.out.write(`${title} · ${lines.length}\n`);
  if (lines.length > 0) {
    io.out.write(`${lines.map((l) => `  ${l}`).join('\n')}\n`);
  } else {
    io.out.write('  none\n');
  }
  return 0;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // show-domains.sh:19-31 — a single non-@ argument shows every level
  if (args.length === 1 && !args[0].startsWith('@')) {
    const usersText = readIfExists(ctx.usersLua) ?? '';
    const r = resolveUser(parseUsersLua(usersText), args[0]);
    if (!r.ok) {
      io.err.write(`${r.message}\n`);
      return 1;
    }
    const usr = r.user;
    const rows = usersText
      .split('\n')
      .filter((l) => l.includes(`user="${usr}"`));
    if (rows.length === 0) {
      io.err.write(`user not found: ${usr}\n`);
      return 1;
    }
    // show-domains.sh:23 — first acct= across the rows (head -n1)
    const acct =
      rows.flatMap((l) =>
        [...l.matchAll(/acct="([^"]+)"/g)].map((m) => m[1]),
      )[0] ?? '';
    io.out.write(`own domains · ${usr}\n`);
    const base = { acct: '', hasDomain: false, label: '', prof: '', usr };
    let code = await show(ctx, io, 'user (all profiles)', {
      ...base,
      level: 'user',
    });
    if (code !== 0) {
      return code;
    }
    // show-domains.sh:26 — profile names in file order, duplicates kept
    const profs = rows.flatMap((l) =>
      [...l.matchAll(/profile="([^"]+)"/g)].map((m) => m[1]),
    );
    for (const prof of profs) {
      code = await show(ctx, io, `profile ${prof}`, {
        ...base,
        level: 'profile',
        prof,
      });
      if (code !== 0) {
        return code;
      }
    }
    return show(ctx, io, `account @${acct}`, {
      ...base,
      acct,
      level: 'account',
    });
  }
  const res = resolveOwnTarget(ctx, args, USAGE);
  if (!res.ok) {
    io.err.write(`${res.message}\n`);
    return 1;
  }
  // show-domains.sh:34 — a domain argument is refused with the usage line
  if (res.target.hasDomain) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  return show(ctx, io, `own domains · ${res.target.label}`, res.target);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
