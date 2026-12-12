#!/usr/bin/env node
// show-domains.ts — own allow/deny domains of a profile, a user (all
// levels) or an account. Arg parsing and the section printing live
// here; the listing is core/users/own-domains.ts listOwnDomains.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { OwnDomainKey } from '../../core/store/tables/own-domains.ts';

import { userKey } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  listOwnDomains,
  ownDomainKey,
  parseOwnTargetArgs,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';
import { readProfiles, requireUser } from '../../core/users/users.ts';

const USAGE =
  'usage: show-domains <account> <user> [profile|all]  or  @<account>';

// print one section: title with count, then the domain lines indented
const printSection = (
  ctx: ServerContext,
  io: CommandStreams,
  title: string,
  key: OwnDomainKey,
): void => {
  const lines = listOwnDomains(ctx, key);
  io.stdout.write(`${title} · ${lines.length}\n`);
  if (lines.length === 0) {
    io.stdout.write('  none\n');
    return;
  }
  io.stdout.write(`${lines.map((line) => `  ${line}`).join('\n')}\n`);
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
    const userLabel = userKey(acct, user);
    io.stdout.write(`own domains · ${userLabel}\n`);

    printSection(ctx, io, 'user (all profiles)', {
      acct,
      level: 'user',
      profile: '',
      user,
    });
    // profile names in the order they appear in the file
    const profileNames = rows.map((row) => row.profile);

    for (const profileName of profileNames) {
      printSection(ctx, io, `profile ${profileName}`, {
        acct,
        level: 'profile',
        profile: profileName,
        user,
      });
    }

    printSection(ctx, io, `account @${acct}`, {
      acct,
      level: 'account',
      profile: '',
      user: '',
    });
    return 0;
  }

  const { remainingArgs, targetSpec } = parseOwnTargetArgs(args, USAGE);
  const target = resolveOwnTarget(ctx, targetSpec);
  if (remainingArgs.length === 1) {
    // validate a single extra arg first so an invalid domain reports its parse error before usage
    requireOwnDomain(remainingArgs[0]);
    throw new NxdError('usage', USAGE);
  }
  if (remainingArgs.length > 1) {
    throw new NxdError('usage', USAGE);
  }
  printSection(ctx, io, `own domains · ${target.label}`, ownDomainKey(target));
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
