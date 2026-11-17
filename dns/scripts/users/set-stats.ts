#!/usr/bin/env node
// set-stats.ts — command logic lives in core/users/set-stats.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { setStats } from '../../../core/users/set-stats.ts';

export const main = setStats;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
