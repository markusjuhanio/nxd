#!/usr/bin/env node
// check-all.ts — command logic lives in core/checks/check-all.ts
import { checkAll } from '../../../core/checks/check-all.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = checkAll;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
