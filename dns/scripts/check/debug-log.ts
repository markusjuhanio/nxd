#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { parseDebugLua } from '../../../core/dnsdist/debug.ts';
import { localHm } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
// debug-log.ts — a user's debug log live (ports debug-log.sh; ctrl+c stops).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { stream } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../../core/users/users.ts';

const USAGE = 'usage: debug-log <user>';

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
  const r = resolveUser(parseUsersLua(usersText), arg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  // debug-log.sh:9-12 — expiry from debug.lua; no users.lua existence check
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const exp = parseDebugLua(readIfExists(ctx.debugLua) ?? '').get(usr);
  if (exp === undefined || exp <= nowSec) {
    io.err.write(
      `debug is not on for ${usr} (start: debug-user ${usr} [minutes])\n`,
    );
    return 1;
  }
  io.out.write(
    `debug log · ${usr} · until ${localHm(exp * 1000)} · ctrl+c to stop\n`,
  );
  // debug-log.sh:15 — exec tail -n 50 -F <log> 2>/dev/null
  const h = stream([bin.tail, '-n', '50', '-F', `${ctx.debugDir}/${usr}.log`], {
    onLine: (line) => io.out.write(`${line}\n`),
    runner: ctx.runner,
    stderr: 'ignore',
  });
  const { code } = await h.closed;
  return code ?? 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
