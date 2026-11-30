#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
// allow-domain.ts — own allow rules in the store: kids/threat
// profile allows bypass that protection, so they ask first. Arg
// parsing, the confirm and the output live here; the store write is
// core/users/own-domains.ts addOwnDomain.
import type { OwnTargetSpec } from '../../core/users/own-domains.ts';

import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  addOwnDomain,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../core/users/own-domains.ts';

const USAGE =
  'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // arg order: usage on the missing target args first, then target
  // resolution, then the domain count/parse — a bad target beats a
  // bad domain, extra args are usage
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
  // the confirm; 'eof' exits silently, 'no' prints cancelled
  if (t.level === 'profile' && (t.prof === 'kids' || t.prof === 'threat')) {
    const ans = await confirm(
      io,
      `allowing ${domainArg} bypasses ${t.prof} protection for this name on ${t.usr}/${t.prof}. continue? (y/n) `,
    );
    if (ans === 'eof') {
      return 1;
    }
    if (ans !== 'yes') {
      io.out.write('cancelled\n');
      return 1;
    }
  }
  // the store write is inside addOwnDomain; a store failure
  // propagates through runMain — a failed child keeps its own exit
  // code. A duplicate row reads 'already present', not 'allowed'.
  const added = await addOwnDomain(ctx, t, 'allow', dom);
  const where =
    t.level === 'profile'
      ? t.label
      : `${t.level === 'user' ? t.usr : t.label} (default and ads profiles)`;
  io.out.write(
    `${!added ? 'already present' : 'allowed'}: ${domainArg} for ${where}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
