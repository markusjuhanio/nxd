// deny-domain.ts — own deny rules in gravity.db (ports deny-domain.sh;
// set -e). Applies to every profile of the level, kids/security included.
import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { execCode, ExecError } from '../runtime/exec.ts';
import { ownAdd, resolveOwnTarget } from './own-domains.ts';
import { reloadLists } from './reload.ts';

const USAGE =
  'usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>';

export const denyDomain = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // deny-domain.sh:9-10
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
  // deny-domain.sh:11-12
  try {
    const r = await ownAdd(ctx, t, 'deny');
    if (!r.ok) {
      io.err.write(`${r.message}\n`);
      return 1;
    }
    await reloadLists(ctx);
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e exits with the child's status; a signal death is 128+n
      return execCode(err);
    }
    throw err;
  }
  // deny-domain.sh:13 — LABEL is "usr (all profiles)" at user level
  io.out.write(`denied: ${t.domainArg} for ${t.label}\n`);
  return 0;
};
