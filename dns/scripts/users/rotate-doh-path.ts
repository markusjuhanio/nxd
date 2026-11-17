#!/usr/bin/env node
// rotate-doh-path.ts — command logic lives in core/users/rotate-doh-path.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { rotateDohPath } from '../../../core/users/rotate-doh-path.ts';

export const main = rotateDohPath;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
