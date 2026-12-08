#!/usr/bin/env node
// rate-limit.ts — per-user / per-account / per-IP query rate limits in
// the `limits` table: read mode prints, write mode goes through
// core/dnsdist/limits.ts applyRateLimit (throws; failures exit non-zero).
// Grammar: no args lists; 'ip' is the per-IP target; '@<account>' the
// account target; '<account> <user>' the user target — one bare
// non-'@' arg is a usage error.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  applyRateLimit,
  formatLimitTargetKey,
  type LimitTarget,
  readLimitMap,
  readLimitValue,
} from '../../core/dnsdist/limits.ts';
import { compareStrings, limitLine } from '../../core/pure/format.ts';
import {
  isValidAccountId,
  isValidQpsLimit,
  isValidUserName,
  parseInt64,
} from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE =
  'usage: rate-limit [ip|@<account>|<account> <user>] [qps]  (no args lists)';

// ipDisplay swaps the leading '_ip' prefix for 'ip', so '_ip' prints
// as 'ip' and '_ipx' as 'ipx'.
const ipDisplay = (k: string): string => {
  return k.startsWith('_ip') ? `ip${k.slice(3)}` : k;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // parse the target first: 'ip' is reserved and checked before the
  // '@account' and '<account> <user>' forms; a single bare arg that is
  // none of those is a usage error
  let target: LimitTarget | null;
  let qps = '';
  const a0 = args[0] ?? '';
  if (a0 === '') {
    target = null; // list mode
  } else if (a0 === 'ip') {
    target = { kind: 'ip' };
    qps = args[1] ?? '';
  } else if (a0.startsWith('@')) {
    const acct = a0.slice(1);
    if (!isValidAccountId(acct)) {
      throw new NxdError('invalid', 'name must be a-z0-9 (account: @name)');
    }
    target = { account: acct, kind: 'account' };
    qps = args[1] ?? '';
  } else {
    const acct = a0;
    const user = args[1] ?? '';
    if (user === '') {
      throw new NxdError('usage', USAGE);
    }
    if (!isValidAccountId(acct) || !isValidUserName(user)) {
      throw new NxdError('invalid', 'use a-z and 0-9 in names');
    }
    target = { account: acct, kind: 'user', user };
    qps = args[2] ?? '';
  }
  if (qps !== '' && !isValidQpsLimit(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }
  if (args.length > 3) {
    throw new NxdError('usage', USAGE);
  }

  const limits = readLimitMap(ctx);

  // read mode
  if (qps === '') {
    if (target === null) {
      if (limits.size === 0) {
        io.stdout.write('no limits set\n');
        return 0;
      }
      for (const k of [...limits.keys()].sort(compareStrings)) {
        io.stdout.write(`${ipDisplay(k)} ${limits.get(k)} qps\n`);
      }
      return 0;
    }
    const k = formatLimitTargetKey(target);
    io.stdout.write(
      `${ipDisplay(k)} ${readLimitValue(limits, k) ?? 'no limit'}\n`,
    );
    return 0;
  }

  // write mode — applyRateLimit owns the store write and throws on failure
  await applyRateLimit(ctx, target as LimitTarget, qps);
  const qn = parseInt64(qps);
  const k = target === null ? '' : formatLimitTargetKey(target);
  if (target?.kind === 'ip') {
    io.stdout.write(`per-IP limit: ${qps} qps (0 = off)\n`);
  } else if (qn === 0n) {
    io.stdout.write(`limit removed from ${k}\n`);
  } else if (target?.kind === 'account') {
    io.stdout.write(
      `limit for account ${target.account}: ${qps} qps shared by all its profiles\n`,
    );
  } else {
    io.stdout.write(`${limitLine(k, qps)}\n`);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
