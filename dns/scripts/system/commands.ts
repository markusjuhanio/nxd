#!/usr/bin/env node
// commands.ts — command logic lives in core/system/commands.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { commands } from '../../../core/system/commands.ts';

export const main = commands;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
