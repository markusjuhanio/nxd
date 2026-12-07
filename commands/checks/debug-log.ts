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
// last parsed field keeps `blocked (<reason>)` whole. Map the result
// to the live palette; first match wins and anything unlisted returns
// the line unchanged.
const DEBUG_COLORS: [(result: string) => boolean, string][] = [
  [(r) => r === 'ok', '32'],
  [(r) => r.startsWith('blocked ('), '31'],
  [(r) => r === 'safesearch', '33'],
  [(r) => r === 'refused (limit)', '35'],
];

const colorDebugLine = (line: string): string => {
  const result = splitFields(line, 5)[4];
  const col = DEBUG_COLORS.find(([test]) => test(result))?.[1];
  return col === undefined ? line : `${ESC}[${col}m${line}${ESC}[0m`;
};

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
    onLine: (line) =>
      io.stdout.write(
        `${io.stdoutIsTerminal === true ? colorDebugLine(line) : line}\n`,
      ),
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  const { code } = await h.closed;
  return code ?? 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
