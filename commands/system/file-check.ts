#!/usr/bin/env node
// file-check.ts — monitored-file drift check:
// `file-check accept` saves the sha256/symlink baseline, plain
// `file-check` diffs the live tree against it and reports changes.
// check/details call the same runFileCheck for their Files/security rows.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  formatFileCheckStatus,
  runFileCheck,
} from '../../core/checks/files.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const r = await runFileCheck(ctx, { accept: args[0] === 'accept' });
  io.stderr.write(r.diagnostics + (r.crash === null ? '' : `${r.crash}\n`));
  // the only nonzero exit is a missing baseline; a
  // mid-run crash is reported through `crash`
  if (r.kind === 'no-baseline') {
    throw new NxdError('failed', formatFileCheckStatus(r));
  }
  io.stdout.write(r.text);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
