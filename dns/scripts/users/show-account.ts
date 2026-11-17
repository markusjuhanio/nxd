#!/usr/bin/env node
// show-account.ts — command logic lives in core/accounts/show-account.ts
import { showAccount } from '../../../core/accounts/show-account.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = showAccount;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
