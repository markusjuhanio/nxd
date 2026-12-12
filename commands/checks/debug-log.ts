#!/usr/bin/env node
// debug-log.ts — a user's debug log live; ctrl+c stops. The header
// is rendered here; the tail itself is output plumbing and stays in
// the command.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getDebugState } from '../../core/dnsdist/debug.ts';
import { formatLocalTime, splitFields } from '../../core/pure/format.ts';
import { programPaths } from '../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { stream } from '../../core/runtime/exec-stream.ts';

const USAGE = 'usage: debug-log <account> <user>';

const ESC = '\u001b';

// debug-log output lines end with the result field — dnsdist.conf's
// debugLog writes `HH:MM:SS profile TYPE name result` and the
// last parsed field keeps `blocked (<reason>)` whole.
const DEBUG_RESULT_COLORS = new Map<string, string>([
  ['ok', '32'],
  ['refused (limit)', '35'],
  ['safesearch', '33'],
]);

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const acct = args[0] ?? '';
  const user = args[1] ?? '';
  if (acct === '' || user === '') {
    throw new NxdError('usage', USAGE);
  }
  const st = getDebugState(ctx, acct, user);
  io.stdout.write(
    `debug log · ${st.user} · until ${formatLocalTime(st.expiresAt * 1000)} · ctrl+c to stop\n`,
  );
  // tail the log; lines are colored by result on a tty
  // only — pipes stay plain
  const h = stream([programPaths.tail, '-n', '50', '-F', st.logPath], {
    onLine: (line) => {
      if (io.stdoutIsTerminal !== true) {
        io.stdout.write(`${line}\n`);
        return;
      }
      const result = splitFields(line, 5)[4];
      const color = result.startsWith('blocked (')
        ? '31'
        : DEBUG_RESULT_COLORS.get(result);
      const formatted =
        color === undefined ? line : `${ESC}[${color}m${line}${ESC}[0m`;
      io.stdout.write(`${formatted}\n`);
    },
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  const { code } = await h.closed;
  return code ?? 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
