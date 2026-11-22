#!/usr/bin/env node
// debug-log.ts — a user's debug log live (ports debug-log.sh; ctrl+c
// stops). The header is rendered here; the tail itself is output
// plumbing and stays in the command.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { colorDebugLine, getDebugState } from '../../core/dnsdist/debug.ts';
import { localHm } from '../../core/pure/format.ts';
import { bin } from '../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { stream } from '../../core/runtime/exec.ts';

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
  const st = getDebugState(ctx, arg);
  io.out.write(
    `debug log · ${st.user} · until ${localHm(st.expiresAt * 1000)} · ctrl+c to stop\n`,
  );
  // debug-log.sh:15 — exec tail -n 50 -F <log> 2>/dev/null; lines are
  // colored by result on a tty only — pipes stay plain
  const h = stream([bin.tail, '-n', '50', '-F', st.logPath], {
    onLine: (line) =>
      io.out.write(`${io.tty === true ? colorDebugLine(line) : line}\n`),
    runner: ctx.runner,
    stderr: 'ignore',
  });
  const { code } = await h.closed;
  return code ?? 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
