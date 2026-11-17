#!/usr/bin/env node
// who-ecs.ts — command logic lives in core/users/who-ecs.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { whoEcs } from '../../../core/users/who-ecs.ts';

export const main = whoEcs;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
