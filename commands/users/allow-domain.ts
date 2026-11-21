#!/usr/bin/env node
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
// allow-domain.ts — own allow rules in the store (the gravity.db write
// is gone since C2-1; ports allow-domain.sh; set -e): kids/security
// profile allows bypass that protection, so they ask first. Arg
// parsing, the confirm and the output live here; the store write is
// core/users/own-domains.ts addOwnDomain (core/commands split step 3).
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
  // allow-domain.sh + own_args arg order: usage on the missing target
  // args first, then target resolution, then the domain count/parse —
  // a bad target beats a bad domain, extra args are usage
  if (args.length === 0) {
    throw new NxdError('usage', USAGE);
  }
  const first = args[0];
  let spec: OwnTargetSpec;
  let rest: string[];
  // a service-wide allow would bypass threat blocking for every
  // profile — the service target is deny-only
  if (first === 'service') {
    throw new NxdError('invalid', 'service rules are deny-only');
  }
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
  // allow-domain.sh:13-16 — the confirm; 'eof' exits silently like the
  // bash `read` failure under set -e, 'no' prints cancelled
  if (t.level === 'profile' && (t.prof === 'kids' || t.prof === 'security')) {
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
  // allow-domain.sh:17-18 — the own_add store write inside
  // addOwnDomain; a store failure keeps the child's exit code via
  // runMain
  await addOwnDomain(ctx, t, 'allow', dom);
  // allow-domain.sh:19-23
  if (t.level === 'profile') {
    io.out.write(`allowed: ${domainArg} for ${t.label}\n`);
  } else if (t.level === 'user') {
    io.out.write(
      `allowed: ${domainArg} for ${t.usr} (default and ads profiles)\n`,
    );
  } else {
    io.out.write(
      `allowed: ${domainArg} for ${t.label} (default and ads profiles)\n`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
