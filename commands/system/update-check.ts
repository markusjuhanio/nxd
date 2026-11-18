#!/usr/bin/env node
// update-check.ts — command logic lives in core/system/update-check.ts
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { checkUpdates } from '../../core/system/update-check.ts';

export const main = checkUpdates;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
