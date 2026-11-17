#!/usr/bin/env node
// del-profile.ts — command logic lives in core/users/del-profile.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { delProfile } from '../../../core/users/del-profile.ts';

export const main = delProfile;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
