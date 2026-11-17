#!/usr/bin/env node
// reset-logs.ts — command logic lives in core/checks/reset-logs.ts
import { resetLogs } from '../../../core/checks/reset-logs.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = resetLogs;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
