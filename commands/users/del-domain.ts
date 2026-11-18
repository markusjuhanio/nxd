#!/usr/bin/env node
// del-domain.ts — remove a level's own allow/deny rules for a domain
// (ports del-domain.sh; set -e). Arg parsing and output live here; the
// delete + conditional reload is core/pihole/own-domains.ts
// deleteOwnDomain (core/commands split step 3).
import type { OwnTargetSpec } from '../../core/pihole/own-domains.ts';
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  deleteOwnDomain,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/pihole/own-domains.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE =
  'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>';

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
  if (first.startsWith('@')) {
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
  // del-domain.sh:10-12 — own_del runs in || context in bash: false
  // covers "no rule" and any internal failure alike (deleteOwnDomain
  // maps ExecError to false the same way)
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
