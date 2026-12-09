#!/usr/bin/env node
// add-partner.ts — create a partner (an IT company that can own
// customer accounts) in the store (core/partners/lifecycle.ts
// addPartner). The usage check and the printing live here.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { addPartner } from '../../core/partners/lifecycle.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: add-partner <id> <name> <contact-email>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const id = args[0] ?? '';
  const name = args[1] ?? '';
  const contact = args[2] ?? '';
  if (id === '' || name === '' || contact === '') {
    throw new NxdError('usage', USAGE);
  }

  await addPartner(ctx, id, name, contact);
  io.stdout.write(`partner created: ${id}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
