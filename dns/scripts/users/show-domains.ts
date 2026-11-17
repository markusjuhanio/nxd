#!/usr/bin/env node
// show-domains.ts — command logic lives in core/pihole/show-domains.ts
import { showDomains } from '../../../core/pihole/show-domains.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = showDomains;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
