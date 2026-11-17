#!/usr/bin/env node
// rotate-dot-name.ts — command logic lives in core/users/rotate-dot-name.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { rotateDotName } from '../../../core/users/rotate-dot-name.ts';

export const main = rotateDotName;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
