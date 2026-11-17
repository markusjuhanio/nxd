#!/usr/bin/env node
// show-user.ts — command logic lives in core/users/show-user.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { showUser } from '../../../core/users/show-user.ts';

export const main = showUser;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
