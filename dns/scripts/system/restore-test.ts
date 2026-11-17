#!/usr/bin/env node
// restore-test.ts — command logic lives in core/system/restore-test.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { restoreTest } from '../../../core/system/restore-test.ts';

export const main = restoreTest;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
