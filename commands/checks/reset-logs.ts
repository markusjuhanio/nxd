#!/usr/bin/env node
// reset-logs.ts — reset the 7-day counters in check/details; logs are
// NOT deleted (ports reset-logs.sh — the one S2 command that writes
// state).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { resetCheckWindow } from '../../core/checks/since.ts';
import { localYmdHms } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  // reset-logs.sh:5-6 — `date +%s > /etc/check-reset` then the message
  const sec = resetCheckWindow(ctx);
  io.out.write(`counters reset: ${localYmdHms(sec * 1000)}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
