#!/usr/bin/env node
// del-domain.ts — command logic lives in core/pihole/del-domain.ts
import { delDomain } from '../../../core/pihole/del-domain.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = delDomain;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
