#!/usr/bin/env node
// trim-caddy-log.ts — command logic lives in core/system/trim-caddy-log.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { trimCaddyLog } from '../../../core/system/trim-caddy-log.ts';

export const main = trimCaddyLog;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
