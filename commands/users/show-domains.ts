#!/usr/bin/env node
// show-domains.ts — own allow/deny domains of a profile, a user (all
// levels) or an account (ports show-domains.sh). Arg parsing and the
// section printing live here; the listing is core/pihole/own-domains.ts
// listOwnDomains (core/commands split step 3).
import type {
  OwnTarget,
  OwnTargetSpec,
} from '../../core/pihole/own-domains.ts';
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  listOwnDomains,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/pihole/own-domains.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { readIfExists } from '../../core/runtime/fsx.ts';
import { luaFields, requireUser } from '../../core/users/users.ts';

const USAGE = 'usage: show-domains <user> [profile|all]  or  @<account>';

// show-domains.sh:12-17 — list first, then "title · count" and the
// indented lines. listOwnDomains is non-strict: a pihole-FTL failure
// still prints degraded "· 0"/"  none" sections; only a spawn-level
// error throws (ExecError → child's exit code via runMain).
const show = async (
  ctx: ServerContext,
  io: Io,
  title: string,
  target: OwnTarget,
): Promise<void> => {
  const lines = await listOwnDomains(ctx, target);
  io.out.write(`${title} · ${lines.length}\n`);
  if (lines.length > 0) {
    io.out.write(`${lines.map((l) => `  ${l}`).join('\n')}\n`);
  } else {
    io.out.write('  none\n');
  }
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // show-domains.sh:19-31 — a single non-@ argument shows every level
  if (args.length === 1 && !args[0].startsWith('@')) {
    const usersText = readIfExists(ctx.usersLua) ?? '';
    const usr = requireUser(usersText, args[0]);
    const rows = usersText
      .split('\n')
      .filter((l) => l.includes(`user="${usr}"`));
    // show-domains.sh:23 — first acct= across the rows (head -n1)
    const acct = rows.flatMap((l) => luaFields(l, 'acct'))[0] ?? '';
    io.out.write(`own domains · ${usr}\n`);
    const base = { acct: '', label: '', prof: '', usr };
    await show(ctx, io, 'user (all profiles)', {
      ...base,
      level: 'user',
    });
    // show-domains.sh:26 — profile names in file order, duplicates kept
    const profs = rows.flatMap((l) => luaFields(l, 'profile'));
    for (const prof of profs) {
      await show(ctx, io, `profile ${prof}`, {
        ...base,
        level: 'profile',
        prof,
      });
    }
    await show(ctx, io, `account @${acct}`, {
      ...base,
      acct,
      level: 'account',
    });
    return 0;
  }
  // show-domains.sh:32-38 — own_args resolves the target; a domain
  // argument parses first (invalid domain beats usage) then is refused
  const first = args[0];
  let spec: OwnTargetSpec;
  let rest: string[];
  if (args.length > 0 && first.startsWith('@')) {
    spec = { acct: first.slice(1) };
    rest = args.slice(1);
  } else {
    if (args.length < 2) {
      throw new NxdError('usage', USAGE);
    }
    spec = { profile: args[1], user: first };
    rest = args.slice(2);
  }
  const t = resolveOwnTarget(ctx, spec);
  // own_args parses a single extra arg as a domain — an invalid domain
  // beats the usage refusal — then any extra arg is refused
  // (show-domains.sh:34)
  const domain = rest.length === 1 ? requireOwnDomain(rest[0]) : null;
  if (rest.length > 1 || domain !== null) {
    throw new NxdError('usage', USAGE);
  }
  await show(ctx, io, `own domains · ${t.label}`, t);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
