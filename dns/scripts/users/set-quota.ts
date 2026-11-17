#!/usr/bin/env node
// set-quota.ts — command logic lives in core/accounts/set-quota.ts
import { setQuota } from '../../../core/accounts/set-quota.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = setQuota;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
