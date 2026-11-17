#!/usr/bin/env node
// update-caddy.ts — command logic lives in core/system/update-caddy.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { updateCaddy } from '../../../core/system/update-caddy.ts';

export const main = updateCaddy;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
