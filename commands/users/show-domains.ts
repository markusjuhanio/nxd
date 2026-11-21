#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
// show-domains.ts — own allow/deny domains of a profile, a user (all
// levels), an account or the service level (ports show-domains.sh).
// Arg parsing and the section printing live here; the listing is
// core/users/own-domains.ts listOwnDomains (core/commands split step 3).
import type { OwnTarget, OwnTargetSpec } from '../../core/users/own-domains.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  listOwnDomains,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';
import {
  profilePairsOf,
  requireStoreUser,
  storeProfiles,
} from '../../core/users/users.ts';

const USAGE =
  'usage: show-domains <user> [profile|all]  or  @<account>  or  service';

// show-domains.sh:12-17 — list first, then "title · count" and the
// indented lines. listOwnDomains reads the store: a missing store
// still prints degraded "· 0"/"  none" sections like the failed
// gravity read did.
const show = (
  ctx: ServerContext,
  io: Io,
  title: string,
  target: OwnTarget,
): void => {
  const lines = listOwnDomains(ctx, target);
  io.out.write(`${title} · ${lines.length}\n`);
  if (lines.length > 0) {
    io.out.write(`${lines.map((l) => `  ${l}`).join('\n')}\n`);
  } else {
    io.out.write('  none\n');
  }
};

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  // the literal service level — a global rules section, no user lookup
  if (args.length === 1 && args[0] === 'service') {
    const t = resolveOwnTarget(ctx, { service: true });
    show(ctx, io, `own domains · ${t.label}`, t);
    return 0;
  }
  // show-domains.sh:19-31 — a single non-@ argument shows every level
  if (args.length === 1 && !args[0].startsWith('@')) {
    const usr = requireStoreUser(ctx, args[0]);
    const rows = storeProfiles(ctx, usr);
    // show-domains.sh:23 — first acct= across the rows (head -n1)
    const acct = rows[0]?.acct ?? '';
    io.out.write(`own domains · ${usr}\n`);
    const base = { acct: '', label: '', prof: '', usr };
    show(ctx, io, 'user (all profiles)', {
      ...base,
      level: 'user',
    });
    // show-domains.sh:26 — profile names in seq (file) order, empty
    // values dropped like the old luaFields grep (profilePairsOf)
    const profs = profilePairsOf(rows).map(([, p]) => p);
    for (const prof of profs) {
      show(ctx, io, `profile ${prof}`, {
        ...base,
        level: 'profile',
        prof,
      });
    }
    show(ctx, io, `account @${acct}`, {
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
  show(ctx, io, `own domains · ${t.label}`, t);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
