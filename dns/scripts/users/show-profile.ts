#!/usr/bin/env node
// show-profile.ts — command logic lives in core/users/show-profile.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { showProfile } from '../../../core/users/show-profile.ts';

export const main = showProfile;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
