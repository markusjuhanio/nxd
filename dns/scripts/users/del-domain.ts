#!/usr/bin/env node
// del-domain.ts — remove a level's own allow/deny rules for a domain
// (ports del-domain.sh; set -e).
import { constants } from 'node:os';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { ownDel, resolveOwnTarget } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';

const USAGE =
  'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // del-domain.sh:8-9
  const res = resolveOwnTarget(ctx, args, USAGE);
  if (!res.ok) {
    io.err.write(`${res.message}\n`);
    return 1;
  }
  const t = res.target;
  if (!t.hasDomain) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // del-domain.sh:10-12 — own_del runs in || context in bash: false
  // covers "no rule" and any internal failure alike (ownDel maps
  // ExecError to false the same way)
  const removed = await ownDel(ctx, t);
  if (!removed) {
    io.err.write(
      `no own rule for ${t.domainArg} at ${t.label} (see show-domains)\n`,
    );
    return 1;
  }
  try {
    await reloadLists(ctx);
  } catch (err) {
    if (err instanceof ExecError) {
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
  io.out.write(`removed: ${t.domainArg} from ${t.label}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
