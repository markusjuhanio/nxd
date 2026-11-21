#!/usr/bin/env node
// rate-limit.ts — per-user / per-account / per-IP query rate limits in
// the `limits` table: read mode prints, write mode goes through
// core/dnsdist/limits.ts applyLimit (throws; failures exit non-zero).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  applyLimit,
  limitValue,
  storeLimits,
} from '../../core/dnsdist/limits.ts';
import { cmpStr, limitLine } from '../../core/pure/format.ts';
import {
  bashTestInt,
  validQps,
  validRateLimitTarget,
} from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { resolveStoreUser } from '../../core/users/users.ts';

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
    usr = resolveStoreUser(ctx, usr);
  }
  if (usr !== '' && !validRateLimitTarget(usr)) {
    throw new NxdError('invalid', 'name must be a-z0-9 (account: @name)');
  }
  if (qps !== '' && !validQps(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }
  if (usr === 'ip') {
    usr = '_ip';
  }
  const limits = storeLimits(ctx);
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
  // rate-limit.sh:32-61 — write mode (applyLimit owns :32-57 and throws)
  await applyLimit(ctx, usr, qps);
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
    io.out.write(`${limitLine(usr, qps)}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
