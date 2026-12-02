#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  type AccountDetails,
  getAccount,
} from '../../core/accounts/accounts.ts';
import { type CheckData, getCheck } from '../../core/checks/check.ts';
import { joinToString } from '../../core/pure/format.ts';
import { validAccountId } from '../../core/pure/validate.ts';
import { type Io, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export type ApiCtlResult = {
  check: CheckData;
  getAccountById: AccountDetails;
};

type ActionKey = keyof ApiCtlResult;

export const allowedActions = new Map<
  ActionKey,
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
    'getAccountById',
    {
      action: (ctx, args) => getAccount(ctx, joinToString(args)),
      isValidArgs: (args: string[]) => validAccountId(joinToString(args)),
    },
  ],
]);

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const inputAction = args[0] as ActionKey;
  const inputArgs: string[] = args.slice(1);

  const entry = allowedActions.get(inputAction);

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
