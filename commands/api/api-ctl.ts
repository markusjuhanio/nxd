#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import { getCheck } from '../../core/checks/check.ts';
import { type Io, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const allowedActions = new Map<
  string,
  (ctx: ServerContext) => Promise<unknown>
>([['check', getCheck]]);

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const action = args[0];

  if (args.length !== 1 || action === '') {
    throw new NxdError('usage', 'usage: api-ctl <action>');
  }
  const fn = allowedActions.get(action);

  if (!fn) {
    throw new NxdError('forbidden', 'action not allowed');
  }

  io.out.write(`${JSON.stringify(await fn(ctx))}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
