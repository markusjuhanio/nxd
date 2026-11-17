#!/usr/bin/env node
// check-details.ts — command logic lives in core/checks/check-details.ts
import { checkDetails } from '../../../core/checks/check-details.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = checkDetails;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
