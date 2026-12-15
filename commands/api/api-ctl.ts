#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  type AccountDetails,
  getAccount,
} from '../../core/accounts/accounts.ts';
import { type CheckData, getCheck } from '../../core/checks/check.ts';
import { getUsage, type UsageData } from '../../core/dnsdist/usage.ts';
import {
  DIGITS_PATTERN,
  isValidAccountId,
  isValidName,
  isValidUserName,
} from '../../core/pure/validate.ts';
import {
  type CommandStreams,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  getProfile,
  getUser,
  listAccountUsers,
  type ListedRow,
  listUsers,
  type ProfileInstall,
  type UserDetails,
} from '../../core/users/users.ts';

export type ApiCtlResult = {
  check: CheckData;
  getAccount: AccountDetails;
  getAccountUsers: UserDetails[];
  getUsage: UsageData;
  getUser: UserDetails;
  getUserProfile: ProfileInstall;
  getUsers: ListedRow[];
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
  getAccount: {
    action: (ctx, args) => getAccount(ctx, args[0]),
    isValidArgs: (args: string[]) =>
      args.length === 1 && isValidAccountId(args[0]),
  },
  getAccountUsers: {
    action: (ctx, args) => listAccountUsers(ctx, args[0]),
    isValidArgs: (args: string[]) =>
      args.length === 1 && isValidAccountId(args[0]),
  },
  getUsage: {
    action: (ctx, args) => getUsage(ctx, Number(args[0]), args[1]),
    isValidArgs: (args: string[]) => {
      if (args.length !== 2 || !DIGITS_PATTERN.test(args[0])) {
        return false;
      }
      const days = Number(args[0]);
      return days >= 1 && days <= 90 && isValidAccountId(args[1]);
    },
  },
  getUser: {
    action: (ctx, args) => getUser(ctx, args[0], args[1]),
    isValidArgs: (args: string[]) =>
      args.length === 2 &&
      isValidAccountId(args[0]) &&
      isValidUserName(args[1]),
  },
  getUserProfile: {
    action: (ctx, args) => getProfile(ctx, args[0], args[1], args[2]),
    isValidArgs: (args: string[]) =>
      args.length === 3 &&
      isValidAccountId(args[0]) &&
      isValidUserName(args[1]) &&
      isValidName(args[2]),
  },
  getUsers: {
    action: (ctx) => listUsers(ctx),
    isValidArgs: (args: string[]) => args.length === 0,
  },
};

const writeErrorJson = (io: CommandStreams, error: NxdError): void => {
  io.stdout.write(
    `${JSON.stringify({ error: { kind: error.kind, message: error.message } })}\n`,
  );
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const inputAction = args.at(0);
  const inputArgs = args.slice(1);

  if (
    inputAction === undefined ||
    !Object.hasOwn(allowedActions, inputAction)
  ) {
    const error = new NxdError('forbidden', 'action not allowed');
    writeErrorJson(io, error);
    throw error;
  }

  const entry = allowedActions[inputAction as ActionKey];

  if (!entry.isValidArgs(inputArgs)) {
    const error = new NxdError('invalid', 'invalid arguments');
    writeErrorJson(io, error);
    throw error;
  }

  try {
    const result = await entry.action(ctx, inputArgs);
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  } catch (err) {
    // if error happens in the called function, propagate it to ctl.ts
    if (err instanceof NxdError) {
      writeErrorJson(io, err);
    }
    throw err;
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
