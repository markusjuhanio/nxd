#!/usr/bin/env node
// deny-domain.ts — command logic lives in core/pihole/deny-domain.ts
import { denyDomain } from '../../../core/pihole/deny-domain.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = denyDomain;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
