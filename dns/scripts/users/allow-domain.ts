#!/usr/bin/env node
// allow-domain.ts — command logic lives in core/pihole/allow-domain.ts
import { allowDomain } from '../../../core/pihole/allow-domain.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = allowDomain;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
