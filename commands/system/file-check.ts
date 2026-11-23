#!/usr/bin/env node
// file-check.ts — monitored-file drift check (ports file-check.sh):
// `file-check accept` saves the sha256/symlink baseline, plain
// `file-check` diffs the live tree against it and reports changes.
// check/details call the same checkFiles for their Files/security rows.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { checkFiles, filesStatusText } from '../../core/checks/files.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const r = await checkFiles(ctx, { accept: args[0] === 'accept' });
  io.err.write(r.diagnostics + (r.crash === null ? '' : `${r.crash}\n`));
  // file-check.sh:26 — the only nonzero exit is a missing baseline; a
  // mid-run crash kept bash's exit code but checkFiles now reports it
  // through `crash` instead (plan Limits)
  if (r.kind === 'no-baseline') {
    throw new NxdError('failed', filesStatusText(r));
  }
  io.out.write(r.text);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
