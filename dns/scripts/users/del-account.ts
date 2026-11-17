#!/usr/bin/env node
// del-account.ts — command logic lives in core/accounts/del-account.ts
import { delAccount } from '../../../core/accounts/del-account.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = delAccount;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
