#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
// deny-domain.ts — own deny rules in the store (the gravity.db write
// is gone since C2-1; ports deny-domain.sh; set -e). Applies to every
// profile of the level, kids/security included — no confirm; the
// service target is a global deny. Arg parsing and output live here;
// the store write is core/users/own-domains.ts addOwnDomain
// (core/commands split step 3).
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  addOwnDomain,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>  or  service <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // deny-domain.sh + own_args arg order: usage on the missing target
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
  // deny-domain.sh:11-12 — the own_add store write inside
  // addOwnDomain; a store failure keeps the child's exit code via
  // runMain
  await addOwnDomain(ctx, t, 'deny', dom);
  // deny-domain.sh:13 — LABEL is "usr (all profiles)" at user level
  io.out.write(`denied: ${domainArg} for ${t.label}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
