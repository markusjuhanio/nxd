#!/usr/bin/env node
// usage.ts — command logic lives in core/dnsdist/usage.ts
import { usageReport } from '../../../core/dnsdist/usage.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = usageReport;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
