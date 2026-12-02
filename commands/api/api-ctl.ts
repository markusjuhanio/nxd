#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  type AccountDetails,
  getAccount,
} from '../../core/accounts/accounts.ts';
import { type CheckData, getCheck } from '../../core/checks/check.ts';
import { validAccountId } from '../../core/pure/validate.ts';
import { type Io, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

export type ApiCtlResult = {
  check: CheckData;
  getAccountById: AccountDetails;
};

type ActionKey = keyof ApiCtlResult;

export const allowedActions: {
  [K in ActionKey]: {
    action: (
      ctx: ServerContext,
      args: string[],
    ) => Promise<ApiCtlResult[K]> | ApiCtlResult[K];
    isValidArgs: (args: string[]) => boolean;
  };
} = {
  check: {
    action: (ctx) => getCheck(ctx),
    isValidArgs: (args: string[]) => args.length === 0,
  },
  getAccountById: {
    action: (ctx, args) => getAccount(ctx, args[0]),
    isValidArgs: (args: string[]) =>
      args.length === 1 && validAccountId(args[0]),
  },
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const inputAction = args[0] as ActionKey;
  const inputArgs: string[] = args.slice(1);

  if (!Object.hasOwn(allowedActions, inputAction)) {
    throw new NxdError('forbidden', 'action not allowed');
  }

  const entry = allowedActions[inputAction];

  if (!entry.isValidArgs(inputArgs)) {
    throw new NxdError('invalid', 'bad arguments');
  }

  const fn = entry.action;

  try {
    io.out.write(`${JSON.stringify(await fn(ctx, inputArgs))}\n`);
    return 0;
  } catch (err) {
    // if error happens in the called function, propagate it to ctl.ts
    if (err instanceof NxdError) {
      io.out.write(
        `${JSON.stringify({ error: { kind: err.kind, message: err.message } })}\n`,
      );
    }
    throw err;
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
