#!/usr/bin/env node
// public-stats.ts — command logic lives in core/system/public-stats.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { publicStats } from '../../../core/system/public-stats.ts';

export const main = publicStats;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
