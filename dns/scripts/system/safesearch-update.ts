#!/usr/bin/env node
// safesearch-update.ts — command logic lives in core/system/safesearch-update.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { safesearchUpdate } from '../../../core/system/safesearch-update.ts';

export const main = safesearchUpdate;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
