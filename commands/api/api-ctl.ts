#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import { getAccount } from '../../core/accounts/accounts.ts';
import { getCheck } from '../../core/checks/check.ts';
import { validAccountId } from '../../core/pure/validate.ts';
import { type Io, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export const allowedActions = new Map<
  string,
  {
    action: (ctx: ServerContext, args: string[]) => Promise<unknown> | object;
    isValidArgs: (args: string[]) => boolean;
  }
>([
  [
    'check',
    {
      action: (ctx) => getCheck(ctx),
      isValidArgs: (args: string[]) => args.length === 0,
    },
  ],
  [
    'show-account',
    {
      action: (ctx, args) => getAccount(ctx, args.join(' ')),
      isValidArgs: (args: string[]) => validAccountId(args.join(' ')),
    },
  ],
]);

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const inputAction: string = args[0];
  const inputArgs: string[] = args.slice(1);

  io.out.write(`action: ${inputAction}\n`);
  io.out.write(`args: ${inputArgs.join(' ')}\n`);

  if (!inputAction) {
    throw new NxdError('usage', 'usage: api-ctl <action>');
  }

  const entry = allowedActions.get(inputAction);

  io.out.write(`entry: ${entry ? 'found' : 'not found'}\n`);

  if (!entry) {
    throw new NxdError('forbidden', 'action not allowed');
  }

  if (!entry.isValidArgs(inputArgs)) {
    throw new NxdError('invalid', 'bad arguments');
  }

  const fn = entry.action;

  io.out.write(`${JSON.stringify(await fn(ctx, inputArgs))}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
