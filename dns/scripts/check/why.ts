#!/usr/bin/env node
// why.ts — command logic lives in core/checks/why.ts
import { why } from '../../../core/checks/why.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = why;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
