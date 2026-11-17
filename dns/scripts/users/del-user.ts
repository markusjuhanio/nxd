#!/usr/bin/env node
// del-user.ts — command logic lives in core/users/del-user.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { delUser } from '../../../core/users/del-user.ts';

export const main = delUser;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
