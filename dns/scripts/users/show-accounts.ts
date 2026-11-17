#!/usr/bin/env node
// show-accounts.ts — command logic lives in core/accounts/show-accounts.ts
import { showAccounts } from '../../../core/accounts/show-accounts.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = showAccounts;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
