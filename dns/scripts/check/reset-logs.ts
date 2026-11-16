#!/usr/bin/env node
// reset-logs.ts — reset the 7-day counters in check/details; logs are NOT
// deleted (ports reset-logs.sh — the one S2 command that writes state).
import { writeFileSync } from 'node:fs';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { localYmdHms } from '../../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = (ctx: ServerContext, _args: string[], io: Io): number => {
  const nowMs = ctx.nowMs ?? Date.now();
  // reset-logs.sh:5-6 — `date +%s > /etc/check-reset` then the message
  writeFileSync(ctx.checkReset, `${Math.floor(nowMs / 1000)}\n`);
  io.out.write(`counters reset: ${localYmdHms(nowMs)}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
