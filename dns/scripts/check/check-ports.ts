#!/usr/bin/env node
// check-ports.ts — command logic lives in core/checks/check-ports.ts
import { checkPorts } from '../../../core/checks/check-ports.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = checkPorts;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
