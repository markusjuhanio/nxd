#!/usr/bin/env node
// del-domain.ts — remove a level's own allow/deny rules for a domain.
// Arg parsing and output live here; the store delete is
// core/users/own-domains.ts deleteOwnDomain.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  deleteOwnDomain,
  parseOwnTargetArgs,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: del-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // arg order: usage on the missing target args first, then target
  // resolution, then the domain count/parse
  const { remainingArgs, targetSpec } = parseOwnTargetArgs(args, USAGE);
  const target = resolveOwnTarget(ctx, targetSpec);
  if (remainingArgs.length !== 1) {
    throw new NxdError('usage', USAGE);
  }
  const domainArg = remainingArgs[0];
  const domain = requireOwnDomain(domainArg);

  // deleteOwnDomain returns false when no row was removed, which
  // means there was no rule for this domain
  const removed = await deleteOwnDomain(ctx, target, domain);

  if (!removed) {
    throw new NxdError(
      'not-found',
      `no own rule for ${domainArg} at ${target.label} (see show-domains)`,
    );
  }

  io.stdout.write(`removed: ${domainArg} from ${target.label}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
