#!/usr/bin/env node
// reset-logs.ts — reset the 7-day counters in check/details; logs are
// NOT deleted.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { resetCheckWindow } from '../../core/checks/since.ts';
import { formatLocalDateTime } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): number => {
  // write the reset timestamp, then print the message
  const sec = resetCheckWindow(ctx);
  io.stdout.write(`counters reset: ${formatLocalDateTime(sec * 1000)}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
