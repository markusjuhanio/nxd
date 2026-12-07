#!/usr/bin/env node
// deny-domain.ts — own deny rules in the store. Applies to every
// profile of the level, kids/threat included — no confirm. Arg
// parsing and output live here; the store write is
// core/users/own-domains.ts addOwnDomain.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  addOwnDomain,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: deny-domain <account> <user> <profile|all> <domain>  or  @<account> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // arg order: usage on the missing target args first, then target
  // resolution, then the domain count/parse
  if (args.length === 0) {
    throw new NxdError('usage', USAGE);
  }
  const first = args[0];
  let spec: OwnTargetSpec;
  let rest: string[];
  if (first.startsWith('@')) {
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
  if (rest.length !== 1) {
    throw new NxdError('usage', USAGE);
  }
  const domainArg = rest[0];
  const dom = requireOwnDomain(domainArg);

  // a duplicate row reads 'already present', not 'denied'
  const added = await addOwnDomain(ctx, t, 'deny', dom);

  io.stdout.write(
    `${!added ? 'already present' : 'denied'}: ${domainArg} for ${t.label}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
