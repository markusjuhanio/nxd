#!/usr/bin/env node
// update-profile.ts — command logic lives in core/profiles/update-profile.ts
import { updateProfileCmd } from '../../../core/profiles/update-profile.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = updateProfileCmd;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
