#!/usr/bin/env node
// rate-limit.ts — command logic lives in core/dnsdist/rate-limit.ts
import { rateLimit } from '../../../core/dnsdist/rate-limit.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = rateLimit;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
