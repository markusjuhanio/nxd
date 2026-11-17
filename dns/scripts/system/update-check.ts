#!/usr/bin/env node
// update-check.ts — command logic lives in core/system/update-check.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { updateCheck } from '../../../core/system/update-check.ts';

export const main = updateCheck;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
