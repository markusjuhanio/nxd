#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { limitValue, parseLimitsLua } from '../../../core/dnsdist/limits.ts';
import { clientGroups } from '../../../core/pihole/db.ts';
import { padRight } from '../../../core/pure/format.ts';
// show-user.ts — one user's account, limits, profiles and Pi-hole groups
// (ports show-user.sh).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import {
  luaField,
  parseUsersLua,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: show-user.sh <user>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const arg = args[0];
  if (!arg) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const users = parseUsersLua(usersText);
  const r = resolveUser(users, arg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  // show-user.sh:9 — ROWS = lines containing user="USR"
  const rows = usersText.split('\n').filter((l) => l.includes(`user="${usr}"`));
  if (rows.length === 0) {
    io.err.write(`user not found: ${usr}\n`);
    return 1;
  }
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const lim = (key: string): string => {
    const v = limitValue(limits, key);
    return v === undefined ? 'none' : `${v} qps`;
  };
  // show-user.sh:12 — first acct= across the rows (head -n1)
  const acct =
    rows.flatMap((l) =>
      [...l.matchAll(/acct="([^"]+)"/g)].map((m) => m[1]),
    )[0] ?? '';
  let out = `account: ${acct} (shared limit: ${lim(`@${acct}`)})\n`;
  out += `user limit (per profile): ${lim(usr)}\n\n`;
  out += `${padRight('PROFILE', 12)} ${padRight('ECS', 16)} PIHOLE-GROUP\n`;
  for (const row of rows) {
    const ecs = luaField(row, 'ecs');
    // show-user.sh:18 — ${ECS%/32}: strip one trailing /32
    const ip = ecs.endsWith('/32') ? ecs.slice(0, -3) : ecs;
    // show-user.sh:19-21 — no set -e: a failed query prints Default
    const grp = await clientGroups(ctx, ip);
    out += `${padRight(luaField(row, 'profile'), 12)} ${padRight(ecs, 16)} ${grp === '' ? 'Default' : grp}\n`;
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
