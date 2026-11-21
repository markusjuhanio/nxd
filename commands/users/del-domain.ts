#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
// del-domain.ts — remove a level's own allow/deny rules for a domain
// (ports del-domain.sh; set -e). Arg parsing and output live here; the
// store delete is core/users/own-domains.ts deleteOwnDomain
// (core/commands split step 3).
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  deleteOwnDomain,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>  or  service <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // del-domain.sh + own_args arg order: usage on the missing target
  // args first, then target resolution, then the domain count/parse
  if (args.length === 0) {
    throw new NxdError('usage', USAGE);
  }
  const first = args[0];
  let spec: OwnTargetSpec;
  let rest: string[];
  if (first === 'service') {
    spec = { service: true };
    rest = args.slice(1);
  } else if (first.startsWith('@')) {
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
  if (rest.length !== 1) {
    throw new NxdError('usage', USAGE);
  }
  const domainArg = rest[0];
  const dom = requireOwnDomain(domainArg);
  // del-domain.sh:10-12 — own_del ran in || context in bash: false
  // covers "no rule" — a missing store reads the same way now
  // (deleteOwnDomain's null count → false)
  const removed = await deleteOwnDomain(ctx, t, dom);
  if (!removed) {
    throw new NxdError(
      'not-found',
      `no own rule for ${domainArg} at ${t.label} (see show-domains)`,
    );
  }
  io.out.write(`removed: ${domainArg} from ${t.label}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
