#!/usr/bin/env node
// add-profile.ts — command logic lives in core/users/add-profile.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { addProfile } from '../../../core/users/add-profile.ts';

export const main = addProfile;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
