#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { setQuotaLimits } from '../../../core/accounts/accounts.ts';
import {
  bashTestInt,
  validName,
  validQps,
} from '../../../core/pure/validate.ts';
// set-quota.ts — user/profile limits of an account (ports set-quota.sh;
// set -e). Refuses limits below current usage.
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { atomicRewrite, readIfExists } from '../../../core/runtime/fsx.ts';
import { accountRowStats } from '../../../core/users/users.ts';

const USAGE = 'usage: set-quota.sh <account> <max-users> <max-profiles>';

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  // set-quota.sh:7-9 — ${N:?usage}: unset or empty arg → usage error
  const acct = args[0] ?? '';
  const mu = args[1] ?? '';
  const mp = args[2] ?? '';
  if (acct === '' || mu === '' || mp === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // set-quota.sh:12-14 — name, then both numbers, then >= 1 (bash [ ]
  // decimal compares via bashTestInt; null = >int64 → same || branch)
  if (!validName(acct)) {
    io.err.write('account must be a-z0-9\n');
    return 1;
  }
  if (!validQps(mu) || !validQps(mp)) {
    io.err.write('limits must be numbers\n');
    return 1;
  }
  const muN = bashTestInt(mu);
  const mpN = bashTestInt(mp);
  if (muN === null || muN < 1n || mpN === null || mpN < 1n) {
    io.err.write('limits must be at least 1\n');
    return 1;
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // set-quota.sh:15 — grep -q on a missing file exits 2 → unknown account
  if (!accountsText.includes(`id="${acct}"`)) {
    io.err.write(`unknown account: ${acct}\n`);
    return 1;
  }
  // set-quota.sh:16-17 — NU unique users / NP matching lines; on a
  // missing users.lua grep -c fails → NP='' → the -ge test errors → the
  // || branch fires with an empty count (bug-compatible).
  const usersText = readIfExists(ctx.usersLua);
  const stats = usersText === null ? null : accountRowStats(usersText, acct);
  const nu = stats?.users ?? 0;
  if (muN < BigInt(nu)) {
    io.err.write(`account uses ${nu} users, limit too low\n`);
    return 1;
  }
  if (stats === null) {
    io.err.write('account uses  profiles, limit too low\n');
    return 1;
  }
  const np = stats.profiles;
  if (mpN < BigInt(np)) {
    io.err.write(`account uses ${np} profiles, limit too low\n`);
    return 1;
  }
  // set-quota.sh:20-21 — sed -i preserving owner/mode (sed -i parity),
  // then the echo
  atomicRewrite(ctx.accountsLua, setQuotaLimits(accountsText, acct, mu, mp));
  io.out.write(`quota for ${acct}: ${mu} users, ${mp} profiles\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
