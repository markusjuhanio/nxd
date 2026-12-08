#!/usr/bin/env node
// sync-dnsdist-cert.ts — weekly dnsdist cert sync; command logic lives in
// core/dnsdist/dnsdist.ts
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { syncDnsdistCertificate } from '../../core/dnsdist/dnsdist.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  await syncDnsdistCertificate(ctx);
  io.stdout.write('dnsdist certificate synced and dnsdist restarted\n');
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
