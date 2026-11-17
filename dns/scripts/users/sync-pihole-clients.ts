#!/usr/bin/env node
// sync-pihole-clients.ts — command logic lives in core/pihole/sync-pihole-clients.ts
import { syncClients } from '../../../core/pihole/sync-pihole-clients.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = syncClients;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
