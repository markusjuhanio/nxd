#!/usr/bin/env node
// update-all-profiles.ts — command logic lives in core/profiles/update-all-profiles.ts
import { updateAllProfiles } from '../../../core/profiles/update-all-profiles.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = updateAllProfiles;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
