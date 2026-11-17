#!/usr/bin/env node
// rotate-download-path.ts — command logic lives in core/users/rotate-download-path.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { rotateDownloadPath } from '../../../core/users/rotate-download-path.ts';

export const main = rotateDownloadPath;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
