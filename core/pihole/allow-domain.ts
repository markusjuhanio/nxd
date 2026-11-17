// allow-domain.ts — own allow rules in gravity.db (ports
// allow-domain.sh; set -e): kids/security profile allows bypass that
// protection, so they ask first.
import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { confirm } from '../runtime/cli.ts';
import { execCode, ExecError } from '../runtime/exec.ts';
import { ownAdd, resolveOwnTarget } from './own-domains.ts';
import { reloadLists } from './reload.ts';

const USAGE =
  'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>';

export const allowDomain = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // allow-domain.sh:11-12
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
  // allow-domain.sh:13-16 — the confirm; 'eof' exits silently like the
  // bash `read` failure under set -e, 'no' prints cancelled
  if (t.level === 'profile' && (t.prof === 'kids' || t.prof === 'security')) {
    const ans = await confirm(
      io,
      `allowing ${t.domainArg} bypasses ${t.prof} protection for this name on ${t.usr}/${t.prof}. continue? (y/n) `,
    );
    if (ans === 'eof') {
      return 1;
    }
    if (ans !== 'yes') {
      io.out.write('cancelled\n');
      return 1;
    }
  }
  // allow-domain.sh:17-18 — own_add then reloadlists; a failure at
  // either step skips the rest like set -e
  try {
    const r = await ownAdd(ctx, t, 'allow');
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
  // allow-domain.sh:19-23
  if (t.level === 'profile') {
    io.out.write(`allowed: ${t.domainArg} for ${t.label}\n`);
  } else if (t.level === 'user') {
    io.out.write(
      `allowed: ${t.domainArg} for ${t.usr} (default and ads profiles)\n`,
    );
  } else {
    io.out.write(
      `allowed: ${t.domainArg} for ${t.label} (default and ads profiles)\n`,
    );
  }
  return 0;
};
