#!/usr/bin/env node
// save-admin-log.ts — command logic lives in core/system/save-admin-log.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { saveAdminLog } from '../../../core/system/save-admin-log.ts';

export const main = saveAdminLog;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
