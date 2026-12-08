#!/usr/bin/env node
// allow-domain.ts — own allow rules in the store. An allow in a
// kids/threat profile bypasses that protection, so the user must
// confirm first. Arg parsing, the confirm and the output live here;
// the store write is core/users/own-domains.ts addOwnDomain.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  addOwnDomain,
  parseOwnTargetArgs,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: allow-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // parse target first, then the domain: a bad target fails before
  // a bad domain, extra args are usage
  const { remainingArgs, targetSpec } = parseOwnTargetArgs(args, USAGE);
  const target = resolveOwnTarget(ctx, targetSpec);
  if (remainingArgs.length !== 1) {
    throw new NxdError('usage', USAGE);
  }
  const domainArg = remainingArgs[0];
  const domain = requireOwnDomain(domainArg);

  if (
    target.level === 'profile' &&
    (target.profile === 'kids' || target.profile === 'threat')
  ) {
    if (
      !(await confirmOrCancel(
        io,
        `allowing ${domainArg} bypasses ${target.profile} protection for this name on ${target.label}. continue? (y/n) `,
      ))
    ) {
      return 1;
    }
  }

  // a duplicate row reads 'already present', not 'allowed'
  const added = await addOwnDomain(ctx, target, 'allow', domain);
  const where =
    target.level === 'account'
      ? `${target.label} (default and ads profiles)`
      : target.label;

  io.stdout.write(
    `${!added ? 'already present' : 'allowed'}: ${domainArg} for ${where}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
