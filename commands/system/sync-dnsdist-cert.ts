#!/usr/bin/env node
// sync-dnsdist-cert.ts — weekly dnsdist cert sync; command logic lives in
// core/system/sync-dnsdist-cert.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { syncDnsdistCert } from '../../core/system/sync-dnsdist-cert.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  await syncDnsdistCert(ctx);
  // sync-dnsdist-cert.sh:13
  io.out.write('dnsdist certificate synced and dnsdist restarted\n');
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
