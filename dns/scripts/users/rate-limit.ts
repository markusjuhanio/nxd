#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  applyLimit,
  limitValue,
  parseLimitsLua,
} from '../../../core/dnsdist/limits.ts';
import { cmpStr } from '../../../core/pure/format.ts';
import {
  bashTestInt,
  validQps,
  validRateLimitTarget,
} from '../../../core/pure/validate.ts';
// rate-limit.ts — per-user / per-account / per-IP query rate limits in
// limits.lua (ports rate-limit.sh; no set -e — failures are tolerated).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../../core/users/users.ts';

// rate-limit.sh:26,28 — ${k/#_ip/ip}: prefix substitution, so _ip → ip
// and _ipx → ipx alike.
const ipDisplay = (k: string): string => {
  return k.startsWith('_ip') ? `ip${k.slice(3)}` : k;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // rate-limit.sh:12-16 — resolve non-ip/non-@ targets first, then
  // validate the name, then the qps, THEN ip → _ip.
  let usr = args[0] ?? '';
  const qps = args[1] ?? '';
  if (usr !== '' && usr !== 'ip' && !usr.startsWith('@')) {
    const r = resolveUser(parseUsersLua(readIfExists(ctx.usersLua) ?? ''), usr);
    if (!r.ok) {
      io.err.write(`${r.message}\n`);
      return 1;
    }
    usr = r.user;
  }
  if (usr !== '' && !validRateLimitTarget(usr)) {
    io.err.write('name must be a-z0-9 (account: @name)\n');
    return 1;
  }
  if (qps !== '' && !validQps(qps)) {
    io.err.write('limit must be a number\n');
    return 1;
  }
  if (usr === 'ip') {
    usr = '_ip';
  }
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  // rate-limit.sh:23-30 — read mode
  if (qps === '') {
    if (usr === '') {
      if (limits.size === 0) {
        io.out.write('no limits set\n');
        return 0;
      }
      for (const k of [...limits.keys()].sort(cmpStr)) {
        io.out.write(`${ipDisplay(k)} ${limits.get(k)} qps\n`);
      }
      return 0;
    }
    io.out.write(
      `${ipDisplay(usr)} ${limitValue(limits, usr) ?? 'no limit'}\n`,
    );
    return 0;
  }
  // rate-limit.sh:32-61 — write mode (applyLimit owns :32-57)
  const r = await applyLimit(ctx, usr, qps);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const qn = bashTestInt(qps);
  if (usr === '_ip') {
    io.out.write(`per-IP limit: ${qps} qps (0 = off)\n`);
  } else if (qn === 0n) {
    io.out.write(`limit removed from ${usr}\n`);
  } else if (usr.startsWith('@')) {
    io.out.write(
      `limit for account ${usr.slice(1)}: ${qps} qps shared by all its profiles\n`,
    );
  } else {
    io.out.write(`limit for ${usr}: ${qps} qps per profile\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
