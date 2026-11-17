#!/usr/bin/env node
// public-page.ts — command logic lives in core/system/public-page.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { publicPage } from '../../../core/system/public-page.ts';

export const main = publicPage;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
