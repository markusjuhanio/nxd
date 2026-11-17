#!/usr/bin/env node
// debug-user.ts — command logic lives in core/checks/debug-user.ts
import { debugUser } from '../../../core/checks/debug-user.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = debugUser;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
