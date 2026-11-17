#!/usr/bin/env node
// backup-infra.ts — command logic lives in core/system/backup-infra.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { backupInfra } from '../../../core/system/backup-infra.ts';

export const main = backupInfra;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
