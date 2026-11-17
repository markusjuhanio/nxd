#!/usr/bin/env node
// ovh-dyn.ts — command logic lives in core/system/ovh-dyn.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ovhDyn } from '../../../core/system/ovh-dyn.ts';

export const main = ovhDyn;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
