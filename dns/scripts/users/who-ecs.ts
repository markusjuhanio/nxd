#!/usr/bin/env node
// who-ecs.ts — owner of a virtual ECS address: account, user, profile,
// Pi-hole groups (ports who-ecs.sh).
import { constants } from 'node:os';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { clientGroups } from '../../../core/pihole/db.ts';
import { parseEcsAddress } from '../../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { luaField } from '../../../core/users/users.ts';

const USAGE = 'usage: who-ecs.sh <ip>[/32]';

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
  // who-ecs.sh:6-9 — ${IP%/32} then the 10.x.y.z check; the error shows the
  // stripped value
  const stripped = arg.endsWith('/32') ? arg.slice(0, -3) : arg;
  const ip = parseEcsAddress(arg);
  if (ip === null) {
    io.err.write(`not an ECS address: ${stripped}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // who-ecs.sh:11 — grep 'user=' | grep -F 'ecs="IP/' (fixed substring)
  const rows = usersText
    .split('\n')
    .filter((l) => l.includes('user=') && l.includes(`ecs="${ip}/`));
  if (rows.length === 0) {
    io.err.write(`no profile owns ${ip}\n`);
    return 1;
  }
  // who-ecs.sh:15-16 runs under set -e inside the row loop: a db failure
  // aborts with the child's exit code, after the rows already printed
  for (const row of rows) {
    let grp: string;
    try {
      grp = await clientGroups(ctx, ip, { strict: true });
    } catch (err) {
      if (err instanceof ExecError) {
        // set -e exits with the child's status; a signal death is 128+n
        return (
          err.code ??
          (err.signal === null ? 1 : 128 + constants.signals[err.signal])
        );
      }
      throw err;
    }
    const shown = grp === '' ? 'Default' : grp;
    io.out.write(
      `${luaField(row, 'acct')} ${luaField(row, 'user')} ${luaField(row, 'profile')} ${shown}\n`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
