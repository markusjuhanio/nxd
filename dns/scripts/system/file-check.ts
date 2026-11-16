#!/usr/bin/env node
// file-check.ts — monitored-file drift check (ports file-check.sh):
// `file-check accept` saves the sha256/symlink baseline, plain
// `file-check` diffs the live tree against it and reports changes.
// Called by check-all.sh / check-details.sh (bash until S8) as
// /usr/local/bin/file-check.
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { fileCheck } from '../../../core/checks/files.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';

export const main = (ctx: ServerContext, args: string[], io: Io) => {
  return fileCheck(ctx, { accept: args[0] === 'accept' }, io);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
