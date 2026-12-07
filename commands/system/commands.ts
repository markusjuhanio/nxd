#!/usr/bin/env node
// commands.ts — print the command list (the text lives in
// core/system/command-list.ts as LIST).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { LIST } from '../../core/system/command-list.ts';

export const main = (
  _ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): number => {
  io.stdout.write(LIST);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
