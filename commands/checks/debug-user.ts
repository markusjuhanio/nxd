#!/usr/bin/env node
// debug-user.ts — log one user's DNS queries to RAM for a limited time
// (ports debug-user.sh; set -e). dnsdist writes /run/nxd-debug/<user>.log
// and deletes it when the time is up; off ends it now.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { setDebug } from '../../core/dnsdist/debug.ts';
import { localHm } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: debug-user <user> [minutes|off]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // debug-user.sh:10-11 — ${1:?usage}, ${2:-15}: unset or empty → 15
  const arg = args[0] ?? '';
  const minutes = args[1] || '15';
  if (arg === '') {
    throw new NxdError('usage', USAGE);
  }
  const r = await setDebug(ctx, arg, minutes);
  if (r.expiresAt === null) {
    io.out.write(`debug off: ${r.user}, log deleted\n`);
  } else {
    io.out.write(
      `debug on: ${r.user} until ${localHm(r.expiresAt * 1000)} (view: debug-log ${r.user})\n`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
