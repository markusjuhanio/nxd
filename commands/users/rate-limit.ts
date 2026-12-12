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

const parseRateLimitTarget = (
  args: string[],
  firstArg: string,
): { qps: string; target: LimitTarget } => {
  if (firstArg === 'ip') {
    return { qps: args[1] ?? '', target: { kind: 'ip' } };
  }
  if (firstArg.startsWith('@')) {
    const account = firstArg.slice(1);
    if (!isValidAccountId(account)) {
      throw new NxdError('invalid', 'name must be a-z0-9 (account: @name)');
    }
    return { qps: args[1] ?? '', target: { account, kind: 'account' } };
  }
  const user = args[1] ?? '';
  if (user === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!isValidAccountId(firstArg) || !isValidUserName(user)) {
    throw new NxdError('invalid', 'use a-z and 0-9 in names');
  }
  return {
    qps: args[2] ?? '',
    target: { account: firstArg, kind: 'user', user },
  };
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  if (args.length > 3) {
    throw new NxdError('usage', USAGE);
  }

  const firstArg = args[0] ?? '';
  if (firstArg === '') {
    const limits = readLimitMap(ctx);
    if (limits.size === 0) {
      io.stdout.write('no limits set\n');
      return 0;
    }
    for (const key of [...limits.keys()].sort(compareStrings)) {
      io.stdout.write(`${ipDisplay(key)} ${limits.get(key)} qps\n`);
    }
    return 0;
  }

  const { qps, target } = parseRateLimitTarget(args, firstArg);
  if (qps !== '' && !isValidQpsLimit(qps)) {
    throw new NxdError('invalid', 'limit must be a number');
  }

  // read mode
  if (qps === '') {
    const limits = readLimitMap(ctx);
    const key = formatLimitTargetKey(target);
    io.stdout.write(
      `${ipDisplay(key)} ${readLimitValue(limits, key) ?? 'no limit'}\n`,
    );
    return 0;
  }

  // write mode — applyRateLimit owns the store write and throws on failure
  await applyRateLimit(ctx, target, qps);
  if (target.kind === 'ip') {
    io.stdout.write(`per-IP limit: ${qps} qps (0 = off)\n`);
    return 0;
  }
  const key = formatLimitTargetKey(target);
  if (parseInt64(qps) === 0n) {
    io.stdout.write(`limit removed from ${key}\n`);
    return 0;
  }
  if (target.kind === 'account') {
    io.stdout.write(
      `limit for account ${target.account}: ${qps} qps shared by all its profiles\n`,
    );
    return 0;
  }
  io.stdout.write(`${limitLine(key, qps)}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
