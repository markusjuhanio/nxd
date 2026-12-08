#!/usr/bin/env node
// show-domains.ts — own allow/deny domains of a profile, a user (all
// levels) or an account. Arg parsing and the section printing live
// here; the listing is core/users/own-domains.ts listOwnDomains.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { OwnDomainKey } from '../../core/store/tables/own-domains.ts';
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import { userKey } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  listOwnDomains,
  ownDomainKey,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';
import { readProfiles, requireUser } from '../../core/users/users.ts';

const USAGE =
  'usage: show-domains <account> <user> [profile|all]  or  @<account>';

// print one section: title with count, then the domain lines indented
const show = (
  ctx: ServerContext,
  io: CommandStreams,
  title: string,
  key: OwnDomainKey,
): void => {
  const lines = listOwnDomains(ctx, key);
  io.stdout.write(`${title} · ${lines.length}\n`);
  if (lines.length > 0) {
    io.stdout.write(`${lines.map((l) => `  ${l}`).join('\n')}\n`);
  } else {
    io.stdout.write('  none\n');
  }
};

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  // '<account> <user>' with no third arg shows every level
  if (
    args.length === 2 &&
    !args[0].startsWith('@') &&
    !args[1].startsWith('@')
  ) {
    const { acct, user } = requireUser(ctx, args[0], args[1]);
    const rows = readProfiles(ctx, acct, user);
    const usr = userKey(acct, user);
    io.stdout.write(`own domains · ${usr}\n`);

    show(ctx, io, 'user (all profiles)', {
      acct,
      level: 'user',
      profile: '',
      user,
    });
    // profile names in the order they appear in the file
    const profs = rows.map((r) => r.profile);

    for (const prof of profs) {
      show(ctx, io, `profile ${prof}`, {
        acct,
        level: 'profile',
        profile: prof,
        user,
      });
    }

    show(ctx, io, `account @${acct}`, {
      acct,
      level: 'account',
      profile: '',
      user: '',
    });
    return 0;
  }
  const first = args[0];
  let spec: OwnTargetSpec;
  let rest: string[];
  if (args.length > 0 && first.startsWith('@')) {
    spec = { acct: first.slice(1) };
    rest = args.slice(1);
  } else {
    if (args.length < 3) {
      throw new NxdError('usage', USAGE);
    }
    spec = { account: args[0], profile: args[2], user: args[1] };
    rest = args.slice(3);
  }

  const t = resolveOwnTarget(ctx, spec);
  // an extra arg must be a valid domain; either way, extra args are usage
  const domain = rest.length === 1 ? requireOwnDomain(rest[0]) : null;
  if (rest.length > 1 || domain !== null) {
    throw new NxdError('usage', USAGE);
  }
  show(ctx, io, `own domains · ${t.label}`, ownDomainKey(t));
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
