#!/usr/bin/env node
// allow-domain.ts — own allow rules in the store. An allow in a
// kids/threat profile bypasses that protection, so the user must
// confirm first. Arg parsing, the confirm and the output live here;
// the store write is core/users/own-domains.ts addOwnDomain.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  addOwnDomain,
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

  if (
    t.level === 'profile' &&
    (t.profile === 'kids' || t.profile === 'threat')
  ) {
    if (
      !(await confirmOrCancel(
        io,
        `allowing ${domainArg} bypasses ${t.profile} protection for this name on ${t.label}. continue? (y/n) `,
      ))
    ) {
      return 1;
    }
  }

  // a duplicate row reads 'already present', not 'allowed'
  const added = await addOwnDomain(ctx, t, 'allow', dom);
  const where =
    t.level === 'account' ? `${t.label} (default and ads profiles)` : t.label;

  io.stdout.write(
    `${!added ? 'already present' : 'allowed'}: ${domainArg} for ${where}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
