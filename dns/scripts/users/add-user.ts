#!/usr/bin/env node
// add-user.ts — command logic lives in core/users/add-user.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { addUser } from '../../../core/users/add-user.ts';

export const main = addUser;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
