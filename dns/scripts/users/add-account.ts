#!/usr/bin/env node
// add-account.ts — command logic lives in core/accounts/add-account.ts
import { addAccount } from '../../../core/accounts/add-account.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = addAccount;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
