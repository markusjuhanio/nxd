#!/usr/bin/env node
// sync-dnsdist-cert.ts — command logic lives in core/system/sync-dnsdist-cert.ts
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { syncDnsdistCert } from '../../../core/system/sync-dnsdist-cert.ts';

export const main = syncDnsdistCert;

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
