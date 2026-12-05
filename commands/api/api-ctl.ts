#!/usr/bin/env node
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  type AccountDetails,
  getAccount,
} from '../../core/accounts/accounts.ts';
import { type CheckData, getCheck } from '../../core/checks/check.ts';
import { validAccountId, validUserName } from '../../core/pure/validate.ts';
import { type Io, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { type ScanSubmitResult } from '../../core/scamwatch/queue.ts';
import { submitScan } from '../../core/scamwatch/submit.ts';
import {
  getUser,
  listAccountUsers,
  type ListedRow,
  listUsers,
  type UserDetails,
} from '../../core/users/users.ts';

// the five answers the public report form may show — internal scan
// kinds collapse into 'received' so queue state stays private
export type PublicReportStatus =
  'blocked' | 'nonexistent' | 'official' | 'received' | 'whitelisted';

const PUBLIC_STATUS: Record<ScanSubmitResult['kind'], PublicReportStatus> = {
  active: 'received',
  backoff: 'received',
  blocked: 'blocked',
  cached: 'received',
  nonexistent: 'nonexistent',
  official: 'official',
  'queue-full': 'received',
  queued: 'received',
  seen: 'received',
  whitelisted: 'whitelisted',
};

export type ApiCtlResult = {
  check: CheckData;
  getAccount: AccountDetails;
  getAccountUsers: UserDetails[];
  getUser: UserDetails;
  getUsers: ListedRow[];
  submitScan: { host: string; status: PublicReportStatus };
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
      args.length === 1 && validAccountId(args[0]),
  },
  getAccountUsers: {
    action: (ctx, args) => listAccountUsers(ctx, args[0]),
    isValidArgs: (args: string[]) =>
      args.length === 1 && validAccountId(args[0]),
  },
  getUser: {
    action: (ctx, args) => getUser(ctx, args[0], args[1]),
    isValidArgs: (args: string[]) =>
      args.length === 2 && validAccountId(args[0]) && validUserName(args[1]),
  },
  getUsers: {
    action: (ctx) => listUsers(ctx),
    isValidArgs: (args: string[]) => args.length === 0,
  },
  submitScan: {
    action: async (ctx, args) => {
      const result = await submitScan(ctx, args[0], 'web');
      return { host: result.host, status: PUBLIC_STATUS[result.kind] };
    },
    isValidArgs: (args: string[]) =>
      args.length === 1 && args[0].length >= 1 && args[0].length <= 2048,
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
