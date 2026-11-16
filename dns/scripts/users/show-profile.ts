#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { clientGroups } from '../../../core/pihole/db.ts';
// show-profile.ts — one profile's links, names and Pi-hole group
// (ports show-profile.sh; prints secrets — keep output local).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import {
  luaField,
  parseUsersLua,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: show-profile.sh <user> <profile>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // show-profile.sh:2 — . config.env; export DOMAIN (only DOMAIN is used)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usrArg = args[0];
  if (!usrArg) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  const prof = args[1];
  // show-profile.sh:9 — ${2:?...} is checked AFTER resolve_user
  if (!prof) {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  // show-profile.sh:10 — grep 'user="USR", profile="PROF"'
  const row = usersText
    .split('\n')
    .find((l) => l.includes(`user="${usr}", profile="${prof}"`));
  if (row === undefined) {
    // show-profile.sh:11 — note: stdout, not stderr
    io.out.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  const ecs = luaField(row, 'ecs');
  // show-profile.sh:18 — cut -d/ -f1
  const ip = ecs.split('/')[0];
  // no set -e: a failed query prints Default
  const grp = await clientGroups(ctx, ip);
  io.out.write(`name:      ${usr}/${prof}\n`);
  io.out.write(`DoH URL:   https://${domain}${luaField(row, 'path')}\n`);
  io.out.write(`DoT name:  ${luaField(row, 'sni')}\n`);
  io.out.write(
    `profile:   https://${domain}/${luaField(row, 'dl')}/nxd_doh.mobileconfig\n`,
  );
  io.out.write(`ECS:       ${ecs}\n`);
  io.out.write(`group:     ${grp === '' ? 'Default' : grp}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
