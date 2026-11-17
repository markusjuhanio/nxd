#!/usr/bin/env node
// build-public-page.ts — command logic lives in core/system/build-public-page.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { buildPublicPage } from '../../../core/system/build-public-page.ts';

export const main = buildPublicPage;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
