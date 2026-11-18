#!/usr/bin/env node
// sync-pihole-clients.ts — recreate the Pi-hole client rows
// (comment = user/profile) for every users.lua row (ports
// sync-pihole-clients.sh; NO set -e — extra args ignored like bash).
// The loop lives in core/pihole/clients.ts syncClients; this main only
// wires the per-row hooks to io (core/commands split step 3).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { syncClients } from '../../core/pihole/clients.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  await syncClients(ctx, {
    onError: (message) => io.err.write(`${message}\n`),
    onNamed: (client) =>
      io.out.write(`named ${client.user}/${client.profile} (${client.ip})\n`),
  });
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
