#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { statsDrop } from '../../../core/dnsdist/stats.ts';
// set-stats.ts — turn a user's daily usage counts on/off (ports
// set-stats.sh; set -e). off also deletes the stored historical rows.
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { atomicRewrite, readIfExists } from '../../../core/runtime/fsx.ts';
import {
  parseUsersLua,
  resolveUser,
  setStatsFlag,
} from '../../../core/users/users.ts';

const USAGE = 'usage: set-stats.sh <user> on|off';

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  // set-stats.sh:7-8 — ${N:?usage}: unset or empty arg → usage error
  const arg = args[0] ?? '';
  const mode = args[1] ?? '';
  if (arg === '' || mode === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // set-stats.sh:9-10 — resolve BEFORE the mode check
  const r = resolveUser(parseUsersLua(usersText), arg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  // set-stats.sh:11-12 — mode, then users.lua existence
  if (mode !== 'on' && mode !== 'off') {
    io.err.write('use on or off\n');
    return 1;
  }
  if (!usersText.includes(`user="${usr}"`)) {
    io.err.write(`user not found: ${usr}\n`);
    return 1;
  }
  const nowMs = ctx.nowMs ?? Date.now();
  // set-stats.sh:13-17 — strip stats=false everywhere, re-add when off,
  // then stats_drop removes the user's rows from past days
  atomicRewrite(ctx.usersLua, setStatsFlag(usersText, usr, mode === 'off'));
  if (mode === 'off') {
    statsDrop(ctx, usr, nowMs);
  }
  // set-stats.sh:19-20 — dnsdist re-reads users.lua by itself
  io.out.write(`stats for ${usr}: ${mode}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
