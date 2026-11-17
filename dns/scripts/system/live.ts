#!/usr/bin/env node
// live.ts — command logic lives in core/system/live.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { live } from '../../../core/system/live.ts';

export const main = live;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
