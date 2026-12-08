#!/usr/bin/env node
// update-check.ts — command logic lives in core/system/updates.ts
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { refreshUpdateStatus } from '../../core/system/updates.ts';

export const main = async (ctx: ServerContext): Promise<number> => {
  await refreshUpdateStatus(ctx);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
