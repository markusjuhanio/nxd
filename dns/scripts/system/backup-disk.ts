#!/usr/bin/env node
// backup-disk.ts — command logic lives in core/system/backup-disk.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { backupDisk } from '../../../core/system/backup-disk.ts';

export const main = backupDisk;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
