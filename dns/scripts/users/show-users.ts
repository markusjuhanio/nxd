#!/usr/bin/env node
// show-users.ts — command logic lives in core/users/show-users.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { showUsers } from '../../../core/users/show-users.ts';

export const main = showUsers;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
