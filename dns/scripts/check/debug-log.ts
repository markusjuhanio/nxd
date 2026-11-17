#!/usr/bin/env node
// debug-log.ts — command logic lives in core/checks/debug-log.ts
import { debugLog } from '../../../core/checks/debug-log.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = debugLog;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
