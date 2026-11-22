#!/usr/bin/env node
// update-check.ts — command logic lives in core/system/update-check.ts
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { checkUpdates } from '../../core/system/update-check.ts';

export const main = async (ctx: ServerContext): Promise<number> => {
  await checkUpdates(ctx);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
